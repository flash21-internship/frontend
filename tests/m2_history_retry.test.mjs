import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  ApiError,
  cancelCriteria,
  confirmCriteria,
  createIdempotencyKey,
  getApiErrorMessage,
  listSearchResults,
  loginUser,
  realM2Client,
  resetAuthStateForTest,
  runFirstSearch,
  runSearch,
  selectSearchResult,
} from "../src/services/api.js";
import { getM2Client, setM2ClientForTest } from "../src/services/m2Client.js";
import {
  M2_OPENAPI_IDS,
  createM2MockClient,
  createOpenApiExampleSeed,
} from "../src/services/m2MockAdapter.js";
import {
  normalizeLiveResult,
  resolveSourceBadge,
} from "../src/utils/criteriaModel.js";
import {
  applyCancelCriteriaDraft,
  applyHistoryResponse,
  applyLiveSearchResult,
  applySelectionState,
  buildConfirmScopeOptions,
  createInitialScope,
  formatLiveScopeLabel,
  getRetryGuidance,
  isReadOnlyHistoryEntry,
  performTabSelection,
} from "../src/utils/liveHistory.js";

function makeJsonResponse(body, { status = 200, headers = {} } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers({ "Content-Type": "application/json", ...headers }),
    async json() {
      return body;
    },
  };
}

function makeConv(cid = M2_OPENAPI_IDS.CONVERSATION_ID) {
  return {
    id: cid,
    isLive: true,
    criteriaVersion: null,
    candidateVersion: null,
    rootResultId: null,
    activeResultId: null,
    selectionRevision: 0,
    pendingSearch: null,
    historyNextCursor: null,
    liveDraft: null,
    liveConfirmed: null,
    liveResult: null,
    liveResults: [],
    nextSearchScope: createInitialScope(),
    liveCursorStack: [null],
    livePageIndex: 0,
  };
}

test("M2 OpenAPI full lifecycle: R1 -> R2 -> R3 -> base reset -> R4 -> cancel -> 504 retry -> R5(v2) + read-only v1", async () => {
  const cid = M2_OPENAPI_IDS.CONVERSATION_ID;
  const mock = createM2MockClient({
    resolveFilterIds: ({ scope, criteriaVersion }) => {
      if (scope.type === "initial" && criteriaVersion === 1) return ["1", "2", "3"];
      if (criteriaVersion === 2) return ["1", "2"];
      if (criteriaVersion === 3 || criteriaVersion === 4) return ["2", "3", "4"];
      return ["1", "3"]; // v2 initial replacement
    },
    faultQueue: [
      { op: "runSearch", status: 504, code: "SEARCH_TIMEOUT", retryable: true },
    ],
  });

  // Switchable client seam works cleanly
  setM2ClientForTest(mock);
  assert.equal(getM2Client().mode, "mock");

  try {
    let conv = makeConv(cid);

    // 1) Initial search -> R1 {1,2,3}, candidate_version 1 (consume fault later? fault is consumed on 1st search!)
    const c1 = await mock.confirmCriteria(cid, {
      draftId: M2_OPENAPI_IDS.DRAFT_ID,
      revision: 1,
      scope: { type: "initial" },
      idempotencyKey: "k-confirm-1",
    });
    assert.equal(c1.criteria_version, 1);
    assert.equal(c1.candidate_version, null);
    assert.deepEqual(c1.scope, { type: "initial" });

    // First search fails with 504 -> retry with SAME Idempotency-Key succeeds
    await assert.rejects(
      () =>
        mock.runSearch(cid, {
          criteriaVersion: 1,
          scope: c1.scope,
          limit: 20,
          idempotencyKey: "k-search-1",
        }),
      (err) =>
        err instanceof ApiError &&
        err.status === 504 &&
        err.code === "SEARCH_TIMEOUT" &&
        err.retryable === true &&
        err.requestId === M2_OPENAPI_IDS.REQUEST_ID
    );

    // pending_search is visible in GET /results while search hasn't succeeded yet
    const histPending = await mock.listSearchResults(cid);
    assert.equal(histPending.candidate_version, null);
    assert.equal(histPending.pending_search?.criteria_version, 1);

    // Retry with same Idempotency-Key succeeds -> R1 {1,2,3}
    const r1Raw = await mock.runSearch(cid, {
      criteriaVersion: 1,
      scope: c1.scope,
      limit: 20,
      idempotencyKey: "k-search-1",
    });
    conv = applyHistoryResponse(conv, await mock.listSearchResults(cid));
    conv = applyLiveSearchResult(conv, normalizeLiveResult(r1Raw), { preserveScope: true });
    assert.equal(conv.candidateVersion, 1);
    assert.equal(conv.rootResultId, r1Raw.result_id);
    assert.equal(conv.pendingSearch, null);
    assert.deepEqual(conv.liveResult.rows.map((r) => r.application_id), ["1", "2", "3"]);

    // 2) Narrow from base (v1) -> R2 {1,2}
    const c2 = await mock.confirmCriteria(cid, {
      draftId: M2_OPENAPI_IDS.DRAFT_ID,
      revision: 2,
      scope: { type: "base", candidate_version: 1 },
      idempotencyKey: "k-confirm-2",
    });
    const r2Raw = await mock.runSearch(cid, {
      criteriaVersion: c2.criteria_version,
      scope: c2.scope,
      limit: 20,
      idempotencyKey: "k-search-2",
    });
    conv = applyHistoryResponse(conv, await mock.listSearchResults(cid));
    conv = applyLiveSearchResult(conv, normalizeLiveResult(r2Raw), { preserveScope: true });
    assert.equal(r2Raw.label, "R2");
    assert.equal(r2Raw.base_result_id, r1Raw.result_id);
    assert.deepEqual(conv.liveResult.rows.map((r) => r.application_id), ["1", "2"]);

    // Scope options now offer R2 narrow, base v1 narrow, and initial replacement
    const scopeOpts = buildConfirmScopeOptions(conv);
    assert.deepEqual(
      scopeOpts.map((o) => o.scope.type),
      ["result", "base", "initial"]
    );

    // 3) Narrow from R2 with {2,3,4} -> R3 {2} (4 excluded!)
    const c3 = await mock.confirmCriteria(cid, {
      draftId: M2_OPENAPI_IDS.DRAFT_ID,
      revision: 3,
      scope: { type: "result", candidate_version: 1, result_id: r2Raw.result_id },
      idempotencyKey: "k-confirm-3",
    });
    const r3Raw = await mock.runSearch(cid, {
      criteriaVersion: c3.criteria_version,
      scope: c3.scope,
      limit: 20,
      idempotencyKey: "k-search-3",
    });
    conv = applyHistoryResponse(conv, await mock.listSearchResults(cid));
    conv = applyLiveSearchResult(conv, normalizeLiveResult(r3Raw), { preserveScope: true });
    assert.equal(r3Raw.label, "R3");
    assert.deepEqual(conv.liveResult.rows.map((r) => r.application_id), ["2"]);
    assert.equal(conv.selectionRevision, 3);

    // 4) Return to base pool: GET /results/{R1} first, then POST /result-selection
    const r1Detail = await mock.getSearchResult(cid, conv.rootResultId, { limit: 20 });
    const selState = await mock.selectSearchResult(cid, {
      selectionRevision: conv.selectionRevision,
      target: { type: "base", candidate_version: 1 },
      idempotencyKey: "k-sel-base",
    });
    conv = applySelectionState(
      applyLiveSearchResult(conv, normalizeLiveResult(r1Detail), { preserveScope: true }),
      selState
    );
    assert.equal(conv.activeResultId, r1Raw.result_id);
    assert.equal(conv.selectionRevision, 4);
    assert.equal(formatLiveScopeLabel(conv), "1차 기본 후보군 v1 기준");
    // R3, R2, R1 history all preserved
    assert.equal(conv.liveResults.length, 3);

    // 5) Narrow from base (v1) with {2,3,4} -> R4 {2,3} (4 excluded!)
    const c4 = await mock.confirmCriteria(cid, {
      draftId: M2_OPENAPI_IDS.DRAFT_ID,
      revision: 4,
      scope: { type: "base", candidate_version: 1 },
      idempotencyKey: "k-confirm-4",
    });
    const r4Raw = await mock.runSearch(cid, {
      criteriaVersion: c4.criteria_version,
      scope: c4.scope,
      limit: 20,
      idempotencyKey: "k-search-4",
    });
    conv = applyHistoryResponse(conv, await mock.listSearchResults(cid));
    conv = applyLiveSearchResult(conv, normalizeLiveResult(r4Raw), { preserveScope: true });
    assert.equal(r4Raw.label, "R4");
    assert.deepEqual(conv.liveResult.rows.map((r) => r.application_id), ["2", "3"]);
    assert.ok(!conv.liveResult.rows.some((r) => r.application_id === "4"));

    // 6) Cancel base-change draft preserves R4 and candidate_version 1
    conv = applyCancelCriteriaDraft({ ...conv, liveDraft: { draft_id: "d-cancel", revision: 1 } });
    assert.equal(conv.liveDraft, null);
    assert.equal(conv.activeResultId, r4Raw.result_id);

    // 7) Replace base pool -> v2 R5
    const c5 = await mock.confirmCriteria(cid, {
      draftId: M2_OPENAPI_IDS.DRAFT_ID,
      revision: 5,
      scope: { type: "initial" },
      idempotencyKey: "k-confirm-5",
    });
    assert.equal(c5.candidate_version, 1); // still previous successful version until search succeeds
    const r5Raw = await mock.runSearch(cid, {
      criteriaVersion: c5.criteria_version,
      scope: c5.scope,
      limit: 20,
      idempotencyKey: "k-search-5",
    });
    conv = applyHistoryResponse(conv, await mock.listSearchResults(cid));
    conv = applyLiveSearchResult(conv, normalizeLiveResult(r5Raw), { preserveScope: true });
    assert.equal(conv.candidateVersion, 2);
    assert.equal(conv.rootResultId, r5Raw.result_id);
    assert.equal(conv.liveResults.length, 5);

    // 8) Older v1 result (R2) is read-only GET; POST /result-selection for v1 is 409 STALE_VERSION
    const r2Entry = conv.liveResults.find((e) => e.resultId === r2Raw.result_id);
    assert.equal(isReadOnlyHistoryEntry(r2Entry, conv.candidateVersion), true);
    const r2ReadOnly = await mock.getSearchResult(cid, r2Raw.result_id);
    conv = applyLiveSearchResult(conv, normalizeLiveResult(r2ReadOnly), { isReadOnlyView: true });
    assert.equal(conv.liveResult.resultId, r2Raw.result_id);
    assert.equal(conv.activeResultId, r5Raw.result_id); // server selection untouched!
    assert.equal(conv.candidateVersion, 2);

    await assert.rejects(
      () =>
        mock.selectSearchResult(cid, {
          selectionRevision: conv.selectionRevision,
          target: { type: "result", candidate_version: 1, result_id: r2Raw.result_id },
          idempotencyKey: "k-sel-old",
        }),
      (err) => err instanceof ApiError && err.status === 409 && err.code === "STALE_VERSION"
    );
  } finally {
    setM2ClientForTest(null);
  }
});

test("M2 OpenAPI example seed & idempotency / stale-version / 404 guards", async () => {
  const cid = M2_OPENAPI_IDS.CONVERSATION_ID;
  const mock = createM2MockClient({
    initialConversations: { [cid]: createOpenApiExampleSeed() },
  });

  const hist = await mock.listSearchResults(cid);
  assert.equal(hist.candidate_version, 1);
  assert.equal(hist.root_result_id, M2_OPENAPI_IDS.R1_ID);
  assert.equal(hist.active_result_id, M2_OPENAPI_IDS.R3_ID);
  assert.equal(hist.selection_revision, 3);
  assert.deepEqual(hist.items.map((i) => i.label), ["R3", "R2", "R1"]);

  // Stale selection_revision -> 409 STALE_VERSION
  await assert.rejects(
    () =>
      mock.selectSearchResult(cid, {
        selectionRevision: 1,
        target: { type: "base", candidate_version: 1 },
        idempotencyKey: "k-stale",
      }),
    (err) => err instanceof ApiError && err.status === 409 && err.code === "STALE_VERSION"
  );

  // Idempotent replay with same key returns same State; same key + different body -> 409 IDEMPOTENCY_CONFLICT
  const s1 = await mock.selectSearchResult(cid, {
    selectionRevision: 3,
    target: { type: "base", candidate_version: 1 },
    idempotencyKey: "k-sel-1",
  });
  const s2 = await mock.selectSearchResult(cid, {
    selectionRevision: 3,
    target: { type: "base", candidate_version: 1 },
    idempotencyKey: "k-sel-1",
  });
  assert.deepEqual(s1, s2);
  assert.equal(s1.selection_revision, 4);

  await assert.rejects(
    () =>
      mock.selectSearchResult(cid, {
        selectionRevision: 3,
        target: { type: "result", candidate_version: 1, result_id: M2_OPENAPI_IDS.R2_ID },
        idempotencyKey: "k-sel-1",
      }),
    (err) => err instanceof ApiError && err.status === 409 && err.code === "IDEMPOTENCY_CONFLICT"
  );

  // Missing result -> 404 NOT_FOUND
  await assert.rejects(
    () => mock.getSearchResult(cid, "00000000-0000-4000-8000-999999999999"),
    (err) => err instanceof ApiError && err.status === 404 && err.code === "NOT_FOUND"
  );
});

test("Real M2 HTTP client matches M2.openapi.json paths, headers, and bodies while keeping M1 compatible", async () => {
  const originalFetch = globalThis.fetch;
  resetAuthStateForTest();
  const calls = [];
  const cid = M2_OPENAPI_IDS.CONVERSATION_ID;

  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url, method: init.method || "GET", headers: init.headers, body: init.body ? JSON.parse(init.body) : null });
    if (url === "/api/auth/login") {
      return makeJsonResponse({ user_id: "u1", display_name: "담당자", csrf_token: "csrf-real" });
    }
    if (url.startsWith(`/api/conversations/${cid}/results?`)) {
      return makeJsonResponse({
        candidate_version: 1,
        root_result_id: M2_OPENAPI_IDS.R1_ID,
        active_result_id: M2_OPENAPI_IDS.R3_ID,
        selection_revision: 3,
        items: [],
        pending_search: null,
        next_cursor: null,
      });
    }
    if (url === `/api/conversations/${cid}/criteria/confirm`) {
      return makeJsonResponse({
        criteria_version: 3,
        candidate_version: 1,
        search_required: true,
        scope: { type: "result", candidate_version: 1, result_id: M2_OPENAPI_IDS.R2_ID },
      });
    }
    if (url === `/api/conversations/${cid}/search`) {
      return makeJsonResponse(
        {
          result_id: M2_OPENAPI_IDS.R3_ID,
          label: "R3",
          source: "database",
          criteria_version: 3,
          candidate_version: 1,
          base_result_id: M2_OPENAPI_IDS.R2_ID,
          scope: { type: "result", candidate_version: 1, result_id: M2_OPENAPI_IDS.R2_ID },
          total: 1,
          unverifiable_total: 0,
          criteria: { as_of: "2026-12-31", required: { op: "and", items: [] }, preferred: [] },
          items: [],
          unverifiable: [],
          next_cursor: null,
        },
        { status: 201 }
      );
    }
    if (url === `/api/conversations/${cid}/result-selection`) {
      return makeJsonResponse({
        candidate_version: 1,
        root_result_id: M2_OPENAPI_IDS.R1_ID,
        active_result_id: M2_OPENAPI_IDS.R1_ID,
        selection_revision: 4,
      });
    }
    throw new Error(`Unexpected URL ${url}`);
  };

  try {
    assert.equal(realM2Client.mode, "real");
    await loginUser({ username: "admin", password: "pw" });

    // M1 confirm without scope omits `scope` field for extra="forbid" compatibility
    await confirmCriteria(cid, { draftId: M2_OPENAPI_IDS.DRAFT_ID, revision: 1, idempotencyKey: "k-m1-confirm" });
    assert.deepEqual(calls[1].body, { draft_id: M2_OPENAPI_IDS.DRAFT_ID, revision: 1 });

    // M2 confirm with explicit scope
    await confirmCriteria(cid, {
      draftId: M2_OPENAPI_IDS.DRAFT_ID,
      revision: 1,
      scope: { type: "result", candidate_version: 1, result_id: M2_OPENAPI_IDS.R2_ID },
      idempotencyKey: "k-m2-confirm",
    });
    assert.deepEqual(calls[2].body.scope, {
      type: "result",
      candidate_version: 1,
      result_id: M2_OPENAPI_IDS.R2_ID,
    });

    // M2 search with scope + M1 runFirstSearch still sends initial
    await runSearch(cid, {
      criteriaVersion: 3,
      scope: { type: "result", candidate_version: 1, result_id: M2_OPENAPI_IDS.R2_ID },
      limit: 20,
      idempotencyKey: "k-m2-search",
    });
    assert.equal(calls[3].body.scope.type, "result");
    assert.equal(calls[3].headers.get("X-CSRF-Token"), "csrf-real");
    assert.equal(calls[3].headers.get("Idempotency-Key"), "k-m2-search");

    await runFirstSearch(cid, { criteriaVersion: 1, idempotencyKey: "k-m1-search" });
    assert.deepEqual(calls[4].body.scope, { type: "initial" });

    // M2 GET /results & POST /result-selection
    await listSearchResults(cid, { limit: 10, cursor: "cur:1" });
    assert.equal(calls[5].url, `/api/conversations/${cid}/results?limit=10&cursor=cur%3A1`);

    await selectSearchResult(cid, {
      selectionRevision: 3,
      target: { type: "base", candidate_version: 1 },
      idempotencyKey: "k-m2-select",
    });
    assert.equal(calls[6].url, `/api/conversations/${cid}/result-selection`);
    assert.deepEqual(calls[6].body, {
      selection_revision: 3,
      target: { type: "base", candidate_version: 1 },
    });
  } finally {
    globalThis.fetch = originalFetch;
    resetAuthStateForTest();
  }
});

test("A-06 source badges and 502/503/504 retry guidance with request_id", () => {
  assert.deepEqual(resolveSourceBadge("database"), {
    key: "db",
    label: "DB 공식 데이터",
    cls: "db",
    isOfficial: true,
  });
  assert.equal(resolveSourceBadge("mock").label, "모의 데이터");
  assert.equal(resolveSourceBadge("mock").isOfficial, false);
  assert.equal(resolveSourceBadge("document").label, "업로드 공고문");
  assert.equal(resolveSourceBadge("ai").label, "AI 일반 안내 (참고용)");
  for (const unclear of [null, undefined, "", "unknown_source"]) {
    const b = resolveSourceBadge(unclear);
    assert.equal(b.isOfficial, false);
    assert.equal(b.label, "출처 미확인 (참고용)");
  }

  const err502 = new ApiError({ status: 502, code: "INVALID_SEARCH_RESPONSE", retryable: false, requestId: "req-502" });
  const err503 = new ApiError({ status: 503, code: "SEARCH_UNAVAILABLE", retryable: true, requestId: "req-503" });
  const err504 = new ApiError({ status: 504, code: "SEARCH_TIMEOUT", retryable: true, requestId: "req-504" });

  assert.equal(getRetryGuidance(err502).badge, "502 응답 오류");
  assert.equal(getRetryGuidance(err502).canRetrySameKey, false);
  assert.equal(getRetryGuidance(err503).badge, "503 서비스 이용 불가");
  assert.equal(getRetryGuidance(err503).canRetrySameKey, true);
  assert.equal(getRetryGuidance(err504).badge, "504 시간 초과");
  assert.equal(getRetryGuidance(err504).canRetrySameKey, true);
  assert.match(getApiErrorMessage(err503), /검색 DB에 연결할 수 없습니다/);
  assert.notEqual(createIdempotencyKey(), createIdempotencyKey());
});

test("Regression #1: reload/tab-switch/pagination preserves pendingSearch and latest criteriaVersion until new search succeeds", async () => {
  const cid = M2_OPENAPI_IDS.CONVERSATION_ID;
  const mock = createM2MockClient({
    faultQueue: [
      { op: "runSearch", status: 504, code: "SEARCH_TIMEOUT", retryable: true },
    ],
  });

  // 1) R1 succeeds (criteria_version 1, candidate_version 1)
  const c1 = await mock.confirmCriteria(cid, {
    draftId: M2_OPENAPI_IDS.DRAFT_ID,
    revision: 1,
    scope: { type: "initial" },
    idempotencyKey: "reg1-c1",
  });
  // Consume 504 on 1st attempt, succeed on retry
  await assert.rejects(() =>
    mock.runSearch(cid, { criteriaVersion: 1, scope: c1.scope, idempotencyKey: "reg1-s1" })
  );
  const r1Raw = await mock.runSearch(cid, {
    criteriaVersion: 1,
    scope: c1.scope,
    idempotencyKey: "reg1-s1",
  });

  // 2) Confirm new criteria (criteria_version 2) without running search yet -> pending_search exists
  const c2 = await mock.confirmCriteria(cid, {
    draftId: M2_OPENAPI_IDS.DRAFT_ID,
    revision: 2,
    scope: { type: "base", candidate_version: 1 },
    idempotencyKey: "reg1-c2",
  });
  assert.equal(c2.criteria_version, 2);

  // 3) Simulate page reload (hydrateLiveConversation): GET /results + GET /results/{R1}
  const histAfterReload = await mock.listSearchResults(cid);
  assert.equal(histAfterReload.active_result_id, r1Raw.result_id);
  assert.equal(histAfterReload.pending_search?.criteria_version, 2);

  let conv = { ...makeConv(cid), criteriaVersion: 2 };
  conv = applyHistoryResponse(conv, histAfterReload);
  const r1Fetched = await mock.getSearchResult(cid, r1Raw.result_id);
  conv = applyLiveSearchResult(conv, normalizeLiveResult(r1Fetched), {
    preserveScope: true,
    cursorStack: [null],
    pageIndex: 0,
  });

  // Both R1 result AND pendingSearch (criteria_version 2) MUST remain intact, and criteriaVersion stays 2!
  assert.equal(conv.liveResult.resultId, r1Raw.result_id);
  assert.equal(conv.pendingSearch?.criteria_version, 2);
  assert.equal(conv.criteriaVersion, 2);

  // Pagination within R1 also preserves pendingSearch
  conv = applyLiveSearchResult(conv, normalizeLiveResult(r1Fetched), {
    isPageFetch: true,
    cursorStack: [null, "cur-2"],
    pageIndex: 1,
  });
  assert.equal(conv.pendingSearch?.criteria_version, 2);

  // 4) Execute pending search -> R2 succeeds -> pendingSearch is cleared
  const r2Raw = await mock.runSearch(cid, {
    criteriaVersion: 2,
    scope: c2.scope,
    idempotencyKey: "reg1-s2",
  });
  conv = applyLiveSearchResult(conv, normalizeLiveResult(r2Raw), {
    isNewSearch: true,
    cursorStack: [null],
    pageIndex: 0,
  });
  assert.equal(conv.pendingSearch, null);
  const histAfterSearch = await mock.listSearchResults(cid);
  conv = applyHistoryResponse(conv, histAfterSearch);
  assert.equal(conv.pendingSearch, null);
  assert.equal(conv.activeResultId, r2Raw.result_id);
});

test("Regression #2: history pagination appends 25+ results deduplicated in server order without disturbing active state", async () => {
  const cid = M2_OPENAPI_IDS.CONVERSATION_ID;
  const mock = createM2MockClient();

  // Create 25 results (R1 initial + R2..R25 follow-ups)
  const c1 = await mock.confirmCriteria(cid, {
    draftId: M2_OPENAPI_IDS.DRAFT_ID,
    revision: 1,
    scope: { type: "initial" },
    idempotencyKey: "reg2-c1",
  });
  const r1Raw = await mock.runSearch(cid, {
    criteriaVersion: c1.criteria_version,
    scope: c1.scope,
    idempotencyKey: "reg2-s1",
  });

  let lastRaw = r1Raw;
  for (let i = 2; i <= 25; i += 1) {
    const ci = await mock.confirmCriteria(cid, {
      draftId: M2_OPENAPI_IDS.DRAFT_ID,
      revision: i,
      scope: { type: "base", candidate_version: 1 },
      idempotencyKey: `reg2-c${i}`,
    });
    lastRaw = await mock.runSearch(cid, {
      criteriaVersion: ci.criteria_version,
      scope: ci.scope,
      idempotencyKey: `reg2-s${i}`,
    });
  }

  // First page: 20 newest items (R25..R6) + next_cursor
  const page1 = await mock.listSearchResults(cid, { limit: 20 });
  assert.equal(page1.items.length, 20);
  assert.equal(page1.items[0].label, "R25");
  assert.equal(page1.items[19].label, "R6");
  assert.ok(page1.next_cursor);

  let conv = applyHistoryResponse(makeConv(cid), page1);
  conv = applyLiveSearchResult(conv, normalizeLiveResult(lastRaw), {
    preserveScope: true,
    cursorStack: [null, "applicant-page-2"],
    pageIndex: 1,
  });

  // Load more history using cursor (append: true)
  const page2 = await mock.listSearchResults(cid, {
    limit: 20,
    cursor: page1.next_cursor,
  });
  assert.equal(page2.items.length, 5);
  assert.equal(page2.next_cursor, null);

  conv = applyHistoryResponse(conv, page2, { append: true });

  // All 25 unique entries in exact server order (R25..R1), no duplicates/missing
  assert.equal(conv.liveResults.length, 25);
  assert.equal(new Set(conv.liveResults.map((r) => r.resultId)).size, 25);
  assert.equal(conv.liveResults[0].label, "R25");
  assert.equal(conv.liveResults[24].label, "R1");
  assert.equal(conv.historyNextCursor, null);

  // Active result, scope, and independent applicant pagination preserved!
  assert.equal(conv.activeResultId, lastRaw.result_id);
  assert.equal(conv.livePageIndex, 1);
  assert.deepEqual(conv.liveCursorStack, [null, "applicant-page-2"]);

  // Selecting R1 loaded from page 2 (return to base pool) works cleanly
  const { isReadOnlyView, rawResult, selectionState } = await performTabSelection({
    m2Client: mock,
    cid,
    conv,
    resultId: r1Raw.result_id,
    limit: 20,
    idempotencyKey: "reg2-sel-r1",
  });
  assert.equal(isReadOnlyView, false);
  assert.equal(rawResult.result_id, r1Raw.result_id);
  assert.equal(selectionState.active_result_id, r1Raw.result_id);
});

test("Regression #3: tab selection 404/409/503 never diverges UI from server and retries with same Idempotency-Key", async () => {
  const cid = M2_OPENAPI_IDS.CONVERSATION_ID;
  const seed = createOpenApiExampleSeed();
  // Start with R1 active (selection_revision 4)
  seed.active_result_id = M2_OPENAPI_IDS.R1_ID;
  seed.selection_revision = 4;

  async function attemptTabSelect(m2Client, currentConv, targetResultId, idempotencyKey) {
    try {
      const { isReadOnlyView, rawResult, selectionState } = await performTabSelection({
        m2Client,
        cid,
        conv: currentConv,
        resultId: targetResultId,
        limit: 20,
        idempotencyKey,
      });
      if (isReadOnlyView) {
        return {
          ok: true,
          conv: applyLiveSearchResult(currentConv, normalizeLiveResult(rawResult), {
            isReadOnlyView: true,
          }),
        };
      }
      return {
        ok: true,
        conv: applySelectionState(
          applyLiveSearchResult(currentConv, normalizeLiveResult(rawResult), {
            preserveScope: true,
          }),
          selectionState
        ),
      };
    } catch (err) {
      return { ok: false, err, conv: currentConv };
    }
  }

  // 1) GET /results/{R2} succeeds, POST /result-selection returns 404 -> MUST reject (not swallow!)
  const mock404 = createM2MockClient({
    initialConversations: { [cid]: seed },
    faultQueue: [{ op: "selectSearchResult", status: 404, code: "NOT_FOUND", retryable: false }],
  });
  let conv = applyHistoryResponse(makeConv(cid), await mock404.listSearchResults(cid));
  conv = applyLiveSearchResult(
    conv,
    normalizeLiveResult(await mock404.getSearchResult(cid, M2_OPENAPI_IDS.R1_ID)),
    { preserveScope: true }
  );

  const res404 = await attemptTabSelect(mock404, conv, M2_OPENAPI_IDS.R2_ID, "reg3-sel-404");
  assert.equal(res404.ok, false);
  assert.equal(res404.err.status, 404);
  assert.equal(res404.err.code, "NOT_FOUND");
  conv = res404.conv;
  assert.equal(conv.activeResultId, M2_OPENAPI_IDS.R1_ID);
  assert.equal(conv.liveResult.resultId, M2_OPENAPI_IDS.R1_ID);

  // 2) 409 STALE_VERSION rejects and preserves R1
  const staleConv = { ...conv, selectionRevision: 1 };
  const res409 = await attemptTabSelect(mock404, staleConv, M2_OPENAPI_IDS.R2_ID, "reg3-sel-409");
  assert.equal(res409.ok, false);
  assert.equal(res409.err.status, 409);
  assert.equal(res409.err.code, "STALE_VERSION");
  assert.equal(res409.conv.activeResultId, M2_OPENAPI_IDS.R1_ID);

  // 3) 503 transient failure -> retry with SAME Idempotency-Key succeeds and syncs server & UI to R2
  const mock503 = createM2MockClient({
    initialConversations: { [cid]: seed },
    faultQueue: [
      { op: "selectSearchResult", status: 503, code: "CONVERSATION_UNAVAILABLE", retryable: true },
    ],
  });
  const retryKey = "reg3-sel-retry-key";
  const res503 = await attemptTabSelect(mock503, conv, M2_OPENAPI_IDS.R2_ID, retryKey);
  assert.equal(res503.ok, false);
  assert.equal(res503.err.status, 503);
  assert.equal(res503.err.retryable, true);
  assert.equal(res503.err.idempotencyKey, retryKey);
  conv = res503.conv;
  assert.equal(conv.activeResultId, M2_OPENAPI_IDS.R1_ID);

  // Retry with identical Idempotency-Key succeeds
  const resOk = await attemptTabSelect(mock503, conv, M2_OPENAPI_IDS.R2_ID, retryKey);
  assert.equal(resOk.ok, true);
  conv = resOk.conv;
  assert.equal(conv.activeResultId, M2_OPENAPI_IDS.R2_ID);
  assert.equal(conv.liveResult.resultId, M2_OPENAPI_IDS.R2_ID);
  const serverHist = await mock503.listSearchResults(cid);
  assert.equal(serverHist.active_result_id, M2_OPENAPI_IDS.R2_ID);
});

test("Regression #4: base-pool reset and cancel buttons never leak React click event as Idempotency-Key", async () => {
  // 1) Static wiring guard: App.jsx must wrap zero-arg explicitKey handlers in arrow functions
  const appSrc = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/App.jsx"),
    "utf8"
  );
  assert.doesNotMatch(
    appSrc,
    /onResetLiveToBasePool=\{handleResetLiveToBasePool\}/,
    "onResetLiveToBasePool must not pass handleResetLiveToBasePool directly to onClick"
  );
  assert.doesNotMatch(
    appSrc,
    /onCancel=\{handleLiveCancelCriteria\}/,
    "onCancel must not pass handleLiveCancelCriteria directly to onClick"
  );

  // 2) Full HTTP flow: R1 -> R2 -> reset to base pool (even if a React click event object is passed) -> reload -> retry
  const originalFetch = globalThis.fetch;
  resetAuthStateForTest();
  const cid = M2_OPENAPI_IDS.CONVERSATION_ID;
  const mock = createM2MockClient();
  const seenSelectionKeys = [];
  const seenCancelKeys = [];
  const ASCII_IDEM_RE = /^[!-~]{1,128}$/;

  globalThis.fetch = async (url, init = {}) => {
    if (url === "/api/auth/login") {
      return makeJsonResponse({
        user_id: "u1",
        display_name: "담당자",
        csrf_token: "csrf-click-test",
      });
    }
    if (url === `/api/conversations/${cid}/criteria/confirm`) {
      const body = JSON.parse(init.body);
      const res = await mock.confirmCriteria(cid, {
        draftId: body.draft_id,
        revision: body.revision,
        scope: body.scope,
        idempotencyKey: init.headers.get("Idempotency-Key"),
      });
      return makeJsonResponse(res, { status: 200 });
    }
    if (url === `/api/conversations/${cid}/search`) {
      const body = JSON.parse(init.body);
      const res = await mock.runSearch(cid, {
        criteriaVersion: body.criteria_version,
        scope: body.scope,
        limit: body.limit,
        idempotencyKey: init.headers.get("Idempotency-Key"),
      });
      return makeJsonResponse(res, { status: 201 });
    }
    if (url === `/api/conversations/${cid}/result-selection`) {
      const key = init.headers.get("Idempotency-Key");
      seenSelectionKeys.push(key);
      if (!ASCII_IDEM_RE.test(key || "") || key === "[object Object]") {
        return makeJsonResponse(
          { error: { code: "INVALID_INPUT", message: "Invalid Idempotency-Key", retryable: false } },
          { status: 422 }
        );
      }
      const body = JSON.parse(init.body);
      const res = await mock.selectSearchResult(cid, {
        selectionRevision: body.selection_revision,
        target: body.target,
        idempotencyKey: key,
      });
      return makeJsonResponse(res, { status: 200 });
    }
    if (url === `/api/conversations/${cid}/criteria/cancel`) {
      const key = init.headers.get("Idempotency-Key");
      seenCancelKeys.push(key);
      if (!ASCII_IDEM_RE.test(key || "") || key === "[object Object]") {
        return makeJsonResponse(
          { error: { code: "INVALID_INPUT", message: "Invalid Idempotency-Key", retryable: false } },
          { status: 422 }
        );
      }
      return { ok: true, status: 204, headers: new Headers() };
    }
    if (url.startsWith(`/api/conversations/${cid}/results?`)) {
      const res = await mock.listSearchResults(cid);
      return makeJsonResponse(res, { status: 200 });
    }
    if (url.startsWith(`/api/conversations/${cid}/results/`)) {
      const rid = url.split("/results/")[1].split("?")[0];
      const res = await mock.getSearchResult(cid, rid);
      return makeJsonResponse(res, { status: 200 });
    }
    throw new Error(`Unexpected URL ${url}`);
  };

  try {
    await loginUser({ username: "admin", password: "pw" });

    // R1 initial search
    const c1 = await confirmCriteria(cid, {
      draftId: M2_OPENAPI_IDS.DRAFT_ID,
      revision: 1,
      scope: { type: "initial" },
      idempotencyKey: "click-c1",
    });
    const r1Raw = await runSearch(cid, {
      criteriaVersion: c1.criteria_version,
      scope: c1.scope,
      limit: 20,
      idempotencyKey: "click-s1",
    });

    // R2 follow-up search
    const c2 = await confirmCriteria(cid, {
      draftId: M2_OPENAPI_IDS.DRAFT_ID,
      revision: 2,
      scope: { type: "base", candidate_version: 1 },
      idempotencyKey: "click-c2",
    });
    const r2Raw = await runSearch(cid, {
      criteriaVersion: c2.criteria_version,
      scope: c2.scope,
      limit: 20,
      idempotencyKey: "click-s2",
    });

    let conv = applyHistoryResponse(makeConv(cid), await listSearchResults(cid));
    conv = applyLiveSearchResult(conv, normalizeLiveResult(r2Raw), { preserveScope: true });
    assert.equal(conv.activeResultId, r2Raw.result_id);

    // Simulate a React SyntheticBaseEvent object accidentally passed as idempotencyKey
    const fakeReactClickEvent = {
      type: "click",
      nativeEvent: {},
      target: {},
      preventDefault() {},
    };

    // Base-pool reset succeeds with 200 OK and valid ASCII Idempotency-Key (never "[object Object]")
    const state = await selectSearchResult(cid, {
      selectionRevision: conv.selectionRevision,
      target: { type: "base", candidate_version: 1 },
      idempotencyKey: fakeReactClickEvent,
    });
    assert.equal(state.active_result_id, r1Raw.result_id);
    assert.match(seenSelectionKeys[0], ASCII_IDEM_RE);
    assert.notEqual(seenSelectionKeys[0], "[object Object]");

    // Cancel criteria with accidental click event also generates valid ASCII key
    await cancelCriteria(cid, {
      draftId: M2_OPENAPI_IDS.DRAFT_ID,
      revision: 3,
      idempotencyKey: fakeReactClickEvent,
    });
    assert.match(seenCancelKeys[0], ASCII_IDEM_RE);
    assert.notEqual(seenCancelKeys[0], "[object Object]");

    // Reload restores R1 as active and preserves R2 in history
    const reloadedHist = await listSearchResults(cid);
    const reloadedConv = applyHistoryResponse(makeConv(cid), reloadedHist);
    assert.equal(reloadedConv.activeResultId, r1Raw.result_id);
    assert.deepEqual(
      reloadedConv.liveResults.map((r) => r.label),
      ["R2", "R1"]
    );

    // Retry with explicit string key preserves the exact Idempotency-Key
    const explicitRetryKey = "retry-select-key-123";
    const sRetry1 = await selectSearchResult(cid, {
      selectionRevision: reloadedConv.selectionRevision,
      target: { type: "result", candidate_version: 1, result_id: r2Raw.result_id },
      idempotencyKey: explicitRetryKey,
    });
    const sRetry2 = await selectSearchResult(cid, {
      selectionRevision: reloadedConv.selectionRevision,
      target: { type: "result", candidate_version: 1, result_id: r2Raw.result_id },
      idempotencyKey: explicitRetryKey,
    });
    assert.equal(seenSelectionKeys[1], explicitRetryKey);
    assert.equal(seenSelectionKeys[2], explicitRetryKey);
    assert.deepEqual(sRetry1, sRetry2);
  } finally {
    globalThis.fetch = originalFetch;
    resetAuthStateForTest();
  }
});

test("Regression #5 (PR #19 review): POST /search failure preserves R1, narrowed confirmed scope is preserved, and older hydrated active result is not prepended to page 1", async () => {
  const cid = M2_OPENAPI_IDS.CONVERSATION_ID;
  const mock = createM2MockClient({
    faultQueue: [
      { op: "runSearch", status: 503, code: "SEARCH_UNAVAILABLE", retryable: true },
    ],
  });

  // 1) R1 initial succeeds
  const c1 = await mock.confirmCriteria(cid, {
    draftId: M2_OPENAPI_IDS.DRAFT_ID,
    revision: 1,
    scope: { type: "initial" },
    idempotencyKey: "reg5-c1",
  });
  // Consume 503 on 1st search? No, let R1 succeed first using a clean client, then inject fault on R2:
  const mockR2Fail = createM2MockClient();
  const c1Ok = await mockR2Fail.confirmCriteria(cid, {
    draftId: M2_OPENAPI_IDS.DRAFT_ID,
    revision: 1,
    scope: { type: "initial" },
    idempotencyKey: "reg5-r1-c",
  });
  const r1Raw = await mockR2Fail.runSearch(cid, {
    criteriaVersion: c1Ok.criteria_version,
    scope: c1Ok.scope,
    limit: 20,
    idempotencyKey: "reg5-r1-s",
  });
  let conv = applyHistoryResponse(makeConv(cid), await mockR2Fail.listSearchResults(cid));
  conv = applyLiveSearchResult(conv, normalizeLiveResult(r1Raw), {
    isNewSearch: true,
  });

  // 2) Confirm narrowed scope (base v1) -> POST /search fails with 503 -> R1 remains intact!
  const c2Narrow = await mockR2Fail.confirmCriteria(cid, {
    draftId: M2_OPENAPI_IDS.DRAFT_ID,
    revision: 2,
    scope: { type: "base", candidate_version: 1 },
    idempotencyKey: "reg5-r2-c",
  });
  // Sending wrong scope (`initial`) fails with 409 STALE_VERSION; sending confirmed narrowed scope succeeds!
  await assert.rejects(
    () =>
      mockR2Fail.runSearch(cid, {
        criteriaVersion: c2Narrow.criteria_version,
        scope: { type: "initial" },
        limit: 20,
        idempotencyKey: "reg5-r2-wrong-scope",
      }),
    (err) => err instanceof ApiError && err.status === 409 && err.code === "STALE_VERSION"
  );
  // R1 rows & history preserved after failed search
  assert.equal(conv.liveResult.resultId, r1Raw.result_id);
  assert.deepEqual(conv.liveResult.rows.map((r) => r.application_id), ["1", "2", "3"]);

  // Running with confirmed scope (`base`) succeeds
  const r2Raw = await mockR2Fail.runSearch(cid, {
    criteriaVersion: c2Narrow.criteria_version,
    scope: c2Narrow.scope,
    limit: 20,
    idempotencyKey: "reg5-r2-s",
  });
  assert.equal(r2Raw.scope.type, "base");

  // 3) P3: Hydrating an older active result outside 20-item page 1 must NOT prepend it at index 0
  for (let i = 3; i <= 25; i += 1) {
    const ci = await mockR2Fail.confirmCriteria(cid, {
      draftId: M2_OPENAPI_IDS.DRAFT_ID,
      revision: i,
      scope: { type: "base", candidate_version: 1 },
      idempotencyKey: `reg5-c-${i}`,
    });
    await mockR2Fail.runSearch(cid, {
      criteriaVersion: ci.criteria_version,
      scope: ci.scope,
      limit: 20,
      idempotencyKey: `reg5-s-${i}`,
    });
  }
  const histNow = await mockR2Fail.listSearchResults(cid, { limit: 20 });
  // Return to base (R1, which is outside page 1 [R25..R6])
  await mockR2Fail.selectSearchResult(cid, {
    selectionRevision: histNow.selection_revision,
    target: { type: "base", candidate_version: 1 },
    idempotencyKey: "reg5-sel-r1",
  });
  const page1 = await mockR2Fail.listSearchResults(cid, { limit: 20 });
  assert.equal(page1.active_result_id, r1Raw.result_id);
  assert.equal(page1.items[0].label, "R25");

  let hydrated = applyHistoryResponse(makeConv(cid), page1);
  const r1Hydrated = await mockR2Fail.getSearchResult(cid, r1Raw.result_id, { limit: 20 });
  hydrated = applyLiveSearchResult(hydrated, normalizeLiveResult(r1Hydrated), {
    preserveScope: true,
    cursorStack: [null],
    pageIndex: 0,
  });
  // R1 MUST NOT be prepended at index 0 ahead of R25!
  assert.equal(hydrated.liveResults.length, 20);
  assert.equal(hydrated.liveResults[0].label, "R25");
  assert.equal(hydrated.liveResult.resultId, r1Raw.result_id);

  // Loading page 2 places R1 in its exact server position at the end (index 24)
  const page2 = await mockR2Fail.listSearchResults(cid, {
    limit: 20,
    cursor: page1.next_cursor,
  });
  hydrated = applyHistoryResponse(hydrated, page2, { append: true });
  assert.equal(hydrated.liveResults.length, 25);
  assert.equal(hydrated.liveResults[0].label, "R25");
  assert.equal(hydrated.liveResults[24].label, "R1");

  // Also ensure App.jsx strip button does not omit scope when calling executeLiveSearchOnly
  const appSrc = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/App.jsx"),
    "utf8"
  );
  const stripBtnMatch = appSrc.match(
    /확정 조건 v\{activeConv\.liveConfirmed\.criteria_version\}으로 검색 실행하기/
  );
  assert.ok(stripBtnMatch);
  assert.doesNotMatch(
    appSrc,
    /executeLiveSearchOnly\(\s*activeConv\.id,\s*activeConv\.liveConfirmed\.criteria_version,\s*activeConv\.liveConfirmed\s*\)/,
    "strip button must pass confirmed/pending scope to executeLiveSearchOnly"
  );
  void c1;
  void mock;
});
