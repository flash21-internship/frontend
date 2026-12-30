import assert from "node:assert/strict";
import test from "node:test";

import {
  ApiError,
  cancelCriteria,
  confirmCriteria,
  createConversation,
  editCriteria,
  fetchCurrentUser,
  getApiErrorMessage,
  getCriteria,
  getCsrfTokenForTest,
  getSearchResult,
  listConversations,
  listMessages,
  loginUser,
  logoutUser,
  resetAuthStateForTest,
  runFirstSearch,
  runMockCriteriaSearch,
  sendMessage,
  setUnauthorizedHandler,
  simulateChatReply,
} from "../src/services/api.js";
import {
  LIVE_M1_QUICK_PROMPTS,
  buildEditPayload,
  collectRuleMap,
  createStructuredRule,
  formatEvidenceTypeLabel,
  formatGroupLabel,
  formatRuleLabel,
  normalizeLiveResult,
  removeRuleFromGroup,
  updateRuleInGroup,
  validateCriteriaDraft,
} from "../src/utils/criteriaModel.js";

function makeJsonResponse(body, { status = 200, headers = {} } = {}) {
  const hdrs = new Headers({
    "Content-Type": "application/json",
    ...headers,
  });
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: hdrs,
    async json() {
      return body;
    },
  };
}

test("criteriaModel formats rules/groups, builds strict Edit payloads, and preserves opaque application_id", () => {
  const draft = {
    draft_id: "11111111-1111-4111-8111-111111111111",
    revision: 1,
    as_of: "2026-12-31",
    required: {
      op: "and",
      items: [
        {
          op: "or",
          items: [
            { id: "k1", field: "research_field", operator: "eq", value: "인공지능", years: null },
            { id: "k2", field: "research_field", operator: "eq", value: "로봇", years: null },
          ],
        },
        { id: "k3", field: "scie_first_author_count", operator: "gte", value: 1, years: 2 },
      ],
    },
    preferred: [],
    unverifiable: [],
  };

  assert.equal(
    formatRuleLabel(draft.required.items[1]),
    "최근 2년 내 SCIE 등재 학술지 1저자 논문 1편 이상"
  );
  assert.match(formatGroupLabel(draft.required), /연구 분야: 인공지능 또는 연구 분야: 로봇/);
  assert.equal(collectRuleMap(draft).size, 3);

  // Unchanged draft produces null (never sends empty Edit payload)
  assert.equal(buildEditPayload(draft, JSON.parse(JSON.stringify(draft))), null);

  // Changing a rule produces strict Edit payload with only changed fields
  const edited = {
    ...draft,
    required: updateRuleInGroup(draft.required, "k3", { value: 2 }),
  };
  const payload = buildEditPayload(draft, edited);
  assert.deepEqual(Object.keys(payload).sort(), ["draft_id", "required", "revision"]);
  assert.equal(payload.required.items[1].value, 2);

  // Removing a rule prunes empty nested group cleanly
  const pruned = removeRuleFromGroup(
    removeRuleFromGroup(draft.required, "k1"),
    "k2"
  );
  assert.equal(pruned.items.length, 1);
  assert.equal(pruned.items[0].id, "k3");

  const scieRule = createStructuredRule({
    field: "scie_first_author_count",
    value: "2",
    years: "3",
    existingIds: ["k1", "k2", "k3"],
  });
  assert.deepEqual(scieRule, {
    id: "k4",
    field: "scie_first_author_count",
    operator: "gte",
    value: 2,
    years: 3,
  });

  // Creating a structured rule obeys backend contracts
  const newRule = createStructuredRule({
    field: "sci_paper_count",
    value: "3",
    existingIds: ["k1", "k2", "k3"],
  });
  assert.deepEqual(newRule, {
    id: "k4",
    field: "sci_paper_count",
    operator: "gte",
    value: 3,
    years: null,
  });

  // normalizeLiveResult preserves leading zeros & opaque application_id verbatim
  const normalized = normalizeLiveResult(
    {
      result_id: "22222222-2222-4222-8222-222222222222",
      label: "R1",
      source: "mock",
      criteria_version: 1,
      candidate_version: 1,
      base_result_id: null,
      total: 2,
      items: [
        {
          application_id: "00123",
          research_field: "인공지능",
          evidence: [{ id: "1", type: "paper", title: "가상 논문 1", criterion_id: "k3" }],
          matched_preferred: [],
        },
      ],
      unverifiable: [{ criterion_id: "k3", application_id: "a4", reason: "모의 확인 불가" }],
      next_cursor: "22222222-2222-4222-8222-222222222222:1",
    },
    draft
  );
  assert.equal(normalized.isLive, true);
  assert.equal(normalized.rows[0].application_id, "00123");
  assert.equal(normalized.totalCount, 2);
  assert.equal(normalized.nextCursor, "22222222-2222-4222-8222-222222222222:1");

  // validateCriteriaDraft rejects empty research_field, bad as_of, and trims whitespace
  const emptyFieldDraft = {
    ...draft,
    required: updateRuleInGroup(draft.required, "k1", { value: "   " }),
  };
  assert.equal(validateCriteriaDraft(emptyFieldDraft).ok, false);
  assert.equal(validateCriteriaDraft({ ...draft, as_of: "" }).ok, false);
  const paddedDraft = {
    ...draft,
    required: updateRuleInGroup(draft.required, "k1", { value: "  인공지능  " }),
  };
  const validRes = validateCriteriaDraft(paddedDraft);
  assert.equal(validRes.ok, true);
  assert.equal(buildEditPayload(draft, validRes.sanitized), null);
});

test("M1 API client sends memory CSRF, reuses Idempotency-Key on retry, and encodes cursors", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  resetAuthStateForTest();

  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url, init });
    if (url === "/api/auth/login") {
      return makeJsonResponse({
        user_id: "u1",
        display_name: "김담당",
        csrf_token: "csrf-mem-123",
      });
    }
    if (url.startsWith("/api/conversations?")) {
      return makeJsonResponse({ items: [], next_cursor: null });
    }
    if (url === "/api/conversations" && init.method === "POST") {
      return makeJsonResponse(
        {
          conversation_id: "c1",
          title: "심사 1",
          created_at: "2026-12-30T01:00:00Z",
        },
        { status: 201 }
      );
    }
    if (url === "/api/conversations/c1/messages" && init.method === "POST") {
      return makeJsonResponse(
        {
          user_message_id: "m1",
          content: "최근 2년 내 SCIE 등재 학술지에 1저자로 논문을 낸 교수",
          as_of: "2026-12-31",
          created_at: "2026-12-30T01:00:00Z",
        },
        { status: 201 }
      );
    }
    if (url === "/api/conversations/c1/criteria" && init.method === "PATCH") {
      return makeJsonResponse({
        draft_id: "d1",
        revision: 2,
        as_of: "2026-12-31",
        required: { op: "and", items: [] },
        preferred: [],
        unverifiable: [],
      });
    }
    if (url === "/api/conversations/c1/criteria/confirm") {
      return makeJsonResponse({
        criteria_version: 1,
        candidate_version: null,
        search_required: true,
      });
    }
    if (url === "/api/conversations/c1/criteria/cancel") {
      return { ok: true, status: 204, headers: new Headers() };
    }
    if (url === "/api/conversations/c1/search") {
      return makeJsonResponse(
        {
          result_id: "r1",
          label: "R1",
          source: "mock",
          criteria_version: 1,
          candidate_version: 1,
          base_result_id: null,
          total: 2,
          items: [],
          unverifiable: [],
          next_cursor: "r1:1",
        },
        { status: 201 }
      );
    }
    if (url.startsWith("/api/conversations/c1/results/r1?")) {
      return makeJsonResponse({
        result_id: "r1",
        label: "R1",
        source: "mock",
        criteria_version: 1,
        candidate_version: 1,
        base_result_id: null,
        total: 2,
        items: [],
        unverifiable: [],
        next_cursor: null,
      });
    }
    if (url === "/api/auth/logout") {
      return { ok: true, status: 204, headers: new Headers() };
    }
    return makeJsonResponse({ items: [], next_cursor: null });
  };

  try {
    const loginRes = await loginUser({ username: "alice", password: "secret" });
    assert.equal(loginRes.ok, true);
    assert.equal(getCsrfTokenForTest(), "csrf-mem-123");

    await listConversations({ limit: 20, cursor: "cur-1" });
    assert.equal(calls.at(-1).url, "/api/conversations?limit=20&cursor=cur-1");

    await createConversation({ title: "심사 1", idempotencyKey: "fixed-key-1" });
    const createCall = calls.at(-1);
    assert.equal(createCall.init.headers.get("X-CSRF-Token"), "csrf-mem-123");
    assert.equal(createCall.init.headers.get("Idempotency-Key"), "fixed-key-1");
    assert.equal(createCall.init.credentials, "same-origin");
    assert.equal(createCall.init.cache, "no-store");

    await sendMessage("c1", {
      content: "최근 2년 내 SCIE 등재 학술지에 1저자로 논문을 낸 교수",
      asOf: "2026-12-31",
      idempotencyKey: "msg-key-1",
    });
    assert.deepEqual(JSON.parse(calls.at(-1).init.body), {
      content: "최근 2년 내 SCIE 등재 학술지에 1저자로 논문을 낸 교수",
      as_of: "2026-12-31",
    });
    assert.equal(calls.at(-1).init.headers.get("Idempotency-Key"), "msg-key-1");

    await editCriteria("c1", {
      payload: { draft_id: "d1", revision: 1, as_of: "2026-12-31" },
      idempotencyKey: "edit-key-1",
    });
    assert.equal(calls.at(-1).init.method, "PATCH");

    await confirmCriteria("c1", { draftId: "d1", revision: 2, idempotencyKey: "conf-1" });
    assert.deepEqual(JSON.parse(calls.at(-1).init.body), { draft_id: "d1", revision: 2 });

    const cancelled = await cancelCriteria("c1", { draftId: "d1", revision: 2 });
    assert.equal(cancelled, null);

    await runFirstSearch("c1", { criteriaVersion: 1, limit: 2, idempotencyKey: "search-1" });
    assert.deepEqual(JSON.parse(calls.at(-1).init.body), {
      criteria_version: 1,
      scope: { type: "initial" },
      limit: 2,
    });

    await getSearchResult("c1", "r1", { limit: 2, cursor: "r1:2" });
    assert.equal(calls.at(-1).url, "/api/conversations/c1/results/r1?limit=2&cursor=r1%3A2");

    await listMessages("c1", { limit: 50 });
    await getCriteria("c1");
    await logoutUser();
    assert.equal(getCsrfTokenForTest(), null);
  } finally {
    globalThis.fetch = originalFetch;
    resetAuthStateForTest();
  }
});

test("M1 API client handles 401 session expiry, 409 STALE_VERSION, 422 UNVERIFIABLE_REQUIRED, and 502 retryable errors", async () => {
  const originalFetch = globalThis.fetch;
  resetAuthStateForTest();
  let unauthorizedFired = 0;
  setUnauthorizedHandler(() => {
    unauthorizedFired += 1;
  });

  try {
    // Hydrate CSRF via /api/auth/me
    globalThis.fetch = async () =>
      makeJsonResponse({ user_id: "u1", display_name: "Alice", csrf_token: "tok-1" });
    await fetchCurrentUser();
    assert.equal(getCsrfTokenForTest(), "tok-1");

    // 401 clears CSRF and invokes unauthorizedHandler
    globalThis.fetch = async () =>
      makeJsonResponse(
        { error: { code: "UNAUTHENTICATED", message: "expired", retryable: false } },
        { status: 401 }
      );
    await assert.rejects(() => listConversations(), (err) => err instanceof ApiError && err.status === 401);
    assert.equal(getCsrfTokenForTest(), null);
    assert.equal(unauthorizedFired, 1);

    // 409 STALE_VERSION is not retryable with same payload; 502 is retryable with same Idempotency-Key
    globalThis.fetch = async () =>
      makeJsonResponse(
        { error: { code: "STALE_VERSION", message: "stale", retryable: false } },
        { status: 409 }
      );
    await assert.rejects(
      () => confirmCriteria("c1", { draftId: "d1", revision: 1 }),
      (err) => err.code === "STALE_VERSION" && err.retryable === false
    );

    globalThis.fetch = async () =>
      makeJsonResponse(
        { error: { code: "UNVERIFIABLE_REQUIRED", message: "unverifiable", retryable: false } },
        { status: 422 }
      );
    await assert.rejects(
      () => confirmCriteria("c1", { draftId: "d1", revision: 1 }),
      (err) =>
        err.code === "UNVERIFIABLE_REQUIRED" &&
        getApiErrorMessage(err).includes("확인할 수 없는 필수 조건")
    );

    globalThis.fetch = async () =>
      makeJsonResponse(
        { error: { code: "INVALID_SEARCH_RESPONSE", message: "bad", retryable: true } },
        { status: 502 }
      );
    await assert.rejects(
      () => runFirstSearch("c1", { criteriaVersion: 1, idempotencyKey: "keep-same-key" }),
      (err) => err.status === 502 && err.retryable === true && err.idempotencyKey === "keep-same-key"
    );

    globalThis.fetch = async () =>
      makeJsonResponse(
        { error: { code: "SEARCH_UNAVAILABLE", message: "db down", retryable: true } },
        { status: 503 }
      );
    await assert.rejects(
      () => runFirstSearch("c1", { criteriaVersion: 1, idempotencyKey: "keep-db-key" }),
      (err) =>
        err.status === 503 &&
        err.code === "SEARCH_UNAVAILABLE" &&
        err.retryable === true &&
        err.idempotencyKey === "keep-db-key" &&
        getApiErrorMessage(err).includes("검색 DB")
    );
  } finally {
    globalThis.fetch = originalFetch;
    resetAuthStateForTest();
  }
});

test("offline demo parser handles generic wording, PhD + paper bounds, rank ranges, and step-1 custom prompts", () => {
  const mk = (label) => ({
    mandatory: [{ id: "m1", label, enabled: true }],
    preferred: [],
    unverified: [],
  });

  // Generic '검색' no longer triggers 정보검색 over-filtering
  const deptRes = runMockCriteriaSearch({
    criteria: mk("전자과, 컴공과 교수 채용 조건으로 검색해줘"),
  });
  assert.equal(deptRes.totalCount, 48);

  // '박사' does not short-circuit other numeric constraints
  const phdPaperRes = runMockCriteriaSearch({
    criteria: mk("박사 최근 3년 SCIE 4편 이상"),
  });
  assert.equal(phdPaperRes.totalCount, 67);

  // '부교수 이상' includes both 부교수 and 정교수
  const rankRes = runMockCriteriaSearch({
    criteria: mk("부교수 이상"),
  });
  assert.equal(rankRes.totalCount, 79);

  // Step-1 numeric/rank quick prompts produce custom criteria instead of default fallback
  const paperPrompt = simulateChatReply({
    text: "최근 3년 SCIE 4편 이상 채용 조건으로 검색해줘",
    activePool: null,
    activeResult: null,
    uploadedDoc: null,
  });
  assert.equal(paperPrompt.criteriaDraft.mandatory.length, 1);
  assert.equal(paperPrompt.criteriaDraft.mandatory[0].label, "최근 3년 SCIE 4편 이상");

  const rankPrompt = simulateChatReply({
    text: "부교수 이상 채용 조건으로 검색해줘",
    activePool: null,
    activeResult: null,
    uploadedDoc: null,
  });
  assert.equal(rankPrompt.criteriaDraft.mandatory.length, 1);
  assert.equal(rankPrompt.criteriaDraft.mandatory[0].label, "부교수 이상");
});

test("criteriaModel supports backend M1 degree and career rules and evidence badges", () => {
  const degreeRule = createStructuredRule({
    field: "degree",
    major: " 컴퓨터공학 ",
    level: " 박사 ",
    existingIds: ["k1"],
  });
  assert.deepEqual(degreeRule, {
    id: "k2",
    field: "degree",
    operator: "eq",
    value: { level: "박사", major: "컴퓨터공학" },
    years: null,
  });
  assert.equal(formatRuleLabel(degreeRule), "컴퓨터공학 박사학위");

  const careerRule = createStructuredRule({
    field: "career",
    workplace: " 산업체 ",
    minYears: "5",
    existingIds: ["k1", "k2"],
  });
  assert.deepEqual(careerRule, {
    id: "k3",
    field: "career",
    operator: "gte",
    value: { workplace: "산업체", min_years: 5 },
    years: null,
  });
  assert.equal(formatRuleLabel(careerRule), "산업체 경력 5년 이상");

  assert.equal(formatEvidenceTypeLabel("paper"), "논문");
  assert.equal(formatEvidenceTypeLabel("profile"), "프로필");
  assert.equal(formatEvidenceTypeLabel("degree"), "학위");
  assert.equal(formatEvidenceTypeLabel("career"), "경력");

  const draft = {
    draft_id: "33333333-3333-4333-8333-333333333333",
    revision: 1,
    as_of: "2026-12-31",
    required: { op: "and", items: [degreeRule, careerRule] },
    preferred: [],
    unverifiable: [],
  };

  const valid = validateCriteriaDraft(draft);
  assert.equal(valid.ok, true);
  assert.equal(buildEditPayload(draft, valid.sanitized), null);

  // Invalid degree (empty major) and invalid career (min_years out of range)
  const badDegree = {
    ...draft,
    required: updateRuleInGroup(draft.required, "k2", {
      value: { level: "박사", major: "   " },
    }),
  };
  assert.equal(validateCriteriaDraft(badDegree).ok, false);

  const badCareer = {
    ...draft,
    required: updateRuleInGroup(draft.required, "k3", {
      value: { workplace: "산업체", min_years: 0 },
    }),
  };
  assert.equal(validateCriteriaDraft(badCareer).ok, false);

  // Strict Edit payload detects nested degree/career edits
  const edited = {
    ...draft,
    required: updateRuleInGroup(draft.required, "k3", {
      value: { workplace: "산업체", min_years: 7 },
    }),
  };
  const payload = buildEditPayload(draft, edited);
  assert.deepEqual(Object.keys(payload).sort(), ["draft_id", "required", "revision"]);
  assert.equal(payload.required.items[1].value.min_years, 7);

  // normalizeLiveResult preserves degree & career evidence items
  const res = normalizeLiveResult(
    {
      result_id: "44444444-4444-4444-8444-444444444444",
      label: "R1",
      source: "mock",
      criteria_version: 1,
      candidate_version: 1,
      total: 1,
      items: [
        {
          application_id: "A01",
          research_field: null,
          evidence: [
            { id: "E01", type: "degree", title: "컴퓨터공학 박사", criterion_id: "k2" },
            { id: "C01", type: "career", title: "가상전자 연구원", criterion_id: "k3" },
          ],
          matched_preferred: [],
        },
      ],
      unverifiable: [],
      next_cursor: null,
    },
    draft
  );
  assert.equal(res.rows[0].evidence[0].type, "degree");
  assert.equal(res.rows[0].evidence[1].type, "career");
});

test("M1 SCIE 질문은 학회 검색과 별개로 기간과 편수를 유지한다", () => {
  assert.equal(LIVE_M1_QUICK_PROMPTS[0], "최근 2년 내 SCIE 등재 학술지에 1저자로 논문을 게재한 지원자");
  assert.ok(LIVE_M1_QUICK_PROMPTS.every((text) => !text.includes("유명학회")));
  const rule = createStructuredRule({ field: "scie_first_author_count", years: 2, value: 1 });
  assert.equal(formatRuleLabel(rule), "최근 2년 내 SCIE 등재 학술지 1저자 논문 1편 이상");
  const draft = {
    draft_id: "demo", revision: 1, as_of: "2026-12-31",
    required: { op: "and", items: [rule] }, preferred: [],
  };
  const edited = structuredClone(draft);
  edited.required.items[0].value = 2;
  const payload = buildEditPayload(draft, edited);
  assert.deepEqual(payload.required.items[0], { ...rule, value: 2 });
  edited.required.items[0].years = 0;
  assert.equal(validateCriteriaDraft(edited).ok, false);
});
