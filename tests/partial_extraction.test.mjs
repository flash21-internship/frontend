import assert from "node:assert/strict";
import test from "node:test";

import {
  M2_OPENAPI_IDS,
  createM2MockClient,
  createOpenApiExampleSeed,
} from "../src/services/m2MockAdapter.js";
import { normalizeLiveResult } from "../src/utils/criteriaModel.js";
import {
  applyCancelCriteriaDraft,
  applyHistoryResponse,
  applyLiveSearchResult,
  createInitialScope,
  evaluateLiveConfirmGate,
  extractPartialExtractionWarning,
  getActivePartialWarning,
  restorePartialExtractionWarning,
} from "../src/utils/liveHistory.js";

const HANDOFF_PARTIAL_RESPONSE = {
  assistant_content:
    "검색 조건을 확인해 주세요. '최근 2년간 SCIE 제1저자 논문이 있는' 조건은 넣지 못했습니다: 원문에서 확인하지 못했습니다.",
  draft: {
    draft_id: M2_OPENAPI_IDS.DRAFT_ID,
    revision: 1,
    as_of: "2026-12-31",
    required: {
      op: "and",
      items: [
        {
          id: "k1",
          field: "career",
          operator: "gte",
          value: { workplace: "대학", min_years: 1, ongoing: false },
          years: null,
        },
      ],
    },
    preferred: [],
    unverifiable: [],
  },
};

test("Partial extraction fixture blocks first click, keeps spied confirm/search at 0 on review/cancel, and runs once on explicit proceed", async () => {
  const warning = extractPartialExtractionWarning(
    HANDOFF_PARTIAL_RESPONSE.draft,
    HANDOFF_PARTIAL_RESPONSE.assistant_content
  );
  assert.ok(warning);
  assert.equal(warning.draftId, M2_OPENAPI_IDS.DRAFT_ID);
  assert.match(warning.notice, /조건은 넣지 못했습니다/);

  const cid = M2_OPENAPI_IDS.CONVERSATION_ID;
  const mock = createM2MockClient();
  const confirmCalls = [];
  const searchCalls = [];

  // Real spies wrapping mock.confirmCriteria and mock.runSearch
  const spiedClient = {
    async confirmCriteria(targetCid, args) {
      confirmCalls.push({ cid: targetCid, ...args });
      return mock.confirmCriteria(targetCid, args);
    },
    async runSearch(targetCid, args) {
      searchCalls.push({ cid: targetCid, ...args });
      return mock.runSearch(targetCid, args);
    },
  };

  async function tryConfirmAndSearch({ approvedPartialKey, scope }) {
    const approvalKey = `${HANDOFF_PARTIAL_RESPONSE.draft.draft_id}:1:${scope.type}`;
    const gate = evaluateLiveConfirmGate({
      hasRequiredUnverifiable: false,
      hasPartialWarning: Boolean(warning),
      hasExistingPool: false,
      scopeType: scope.type,
      approvedPartialKey,
      currentApprovalKey: approvalKey,
      confirmedRebuild: false,
    });
    if (gate !== "proceed") return { gate, confirmed: null, searched: null };
    const confirmed = await spiedClient.confirmCriteria(cid, {
      draftId: HANDOFF_PARTIAL_RESPONSE.draft.draft_id,
      revision: 1,
      scope,
      idempotencyKey: "partial-confirm-1",
    });
    const searched = await spiedClient.runSearch(cid, {
      criteriaVersion: confirmed.criteria_version,
      scope: confirmed.scope,
      limit: 20,
      idempotencyKey: "partial-search-1",
    });
    return { gate, confirmed, searched };
  }

  // 1) First click triggers reconfirm gate -> spied confirm/search observe 0 calls
  const firstAttempt = await tryConfirmAndSearch({
    approvedPartialKey: null,
    scope: { type: "initial" },
  });
  assert.equal(firstAttempt.gate, "need_partial_reconfirm");
  assert.equal(confirmCalls.length, 0);
  assert.equal(searchCalls.length, 0);

  // 2) Cancel draft clears warning so another draft never inherits it; still 0 calls
  const convWithDraft = {
    id: cid,
    liveDraft: HANDOFF_PARTIAL_RESPONSE.draft,
    partialDraftWarning: warning,
  };
  assert.deepEqual(getActivePartialWarning(convWithDraft), warning);
  const canceled = applyCancelCriteriaDraft(convWithDraft);
  assert.equal(canceled.liveDraft, null);
  assert.equal(canceled.partialDraftWarning, null);
  assert.equal(getActivePartialWarning(canceled), null);
  assert.equal(confirmCalls.length, 0);
  assert.equal(searchCalls.length, 0);

  // 3) Explicit proceed calls spied /criteria/confirm and /search exactly once with selected scope
  const secondAttempt = await tryConfirmAndSearch({
    approvedPartialKey: `${HANDOFF_PARTIAL_RESPONSE.draft.draft_id}:1:initial`,
    scope: { type: "initial" },
  });
  assert.equal(secondAttempt.gate, "proceed");
  assert.equal(confirmCalls.length, 1);
  assert.equal(searchCalls.length, 1);
  assert.deepEqual(confirmCalls[0].scope, { type: "initial" });
  assert.deepEqual(searchCalls[0].scope, { type: "initial" });
  assert.equal(secondAttempt.searched.scope.type, "initial");
});

test("Partial consent never bypasses required unverifiable block or base-pool rebuild confirm, and invalidates on revision/scope change", () => {
  const keyRev1Base = `${M2_OPENAPI_IDS.DRAFT_ID}:1:base:1`;
  const keyRev2Base = `${M2_OPENAPI_IDS.DRAFT_ID}:2:base:1`;
  const keyRev1Initial = `${M2_OPENAPI_IDS.DRAFT_ID}:1:initial`;

  // Required unverifiable ALWAYS blocks even if partial warning was approved
  assert.equal(
    evaluateLiveConfirmGate({
      hasRequiredUnverifiable: true,
      hasPartialWarning: true,
      hasExistingPool: false,
      scopeType: "initial",
      approvedPartialKey: keyRev1Initial,
      currentApprovalKey: keyRev1Initial,
      confirmedRebuild: true,
    }),
    "blocked_unverifiable"
  );

  // Replacing existing base pool still requires rebuild confirm after partial approval
  assert.equal(
    evaluateLiveConfirmGate({
      hasRequiredUnverifiable: false,
      hasPartialWarning: true,
      hasExistingPool: true,
      scopeType: "initial",
      approvedPartialKey: keyRev1Initial,
      currentApprovalKey: keyRev1Initial,
      confirmedRebuild: false,
    }),
    "need_rebuild_confirm"
  );

  // Edit save increments revision -> warning stays attached to draftId AND prior consent is invalidated
  const warning = extractPartialExtractionWarning(
    HANDOFF_PARTIAL_RESPONSE.draft,
    HANDOFF_PARTIAL_RESPONSE.assistant_content
  );
  const editedDraft = { ...HANDOFF_PARTIAL_RESPONSE.draft, revision: 2 };
  assert.deepEqual(
    getActivePartialWarning({ liveDraft: editedDraft, partialDraftWarning: warning }),
    warning
  );
  assert.equal(
    evaluateLiveConfirmGate({
      hasRequiredUnverifiable: false,
      hasPartialWarning: true,
      hasExistingPool: true,
      scopeType: "base",
      approvedPartialKey: keyRev1Base,
      currentApprovalKey: keyRev2Base,
    }),
    "need_partial_reconfirm"
  );

  // Changing scope also invalidates prior consent
  assert.equal(
    evaluateLiveConfirmGate({
      hasRequiredUnverifiable: false,
      hasPartialWarning: true,
      hasExistingPool: true,
      scopeType: "initial",
      approvedPartialKey: keyRev1Base,
      currentApprovalKey: keyRev1Initial,
    }),
    "need_partial_reconfirm"
  );
});

test("Normal clean draft shows no warning; no-draft response in R2 preserves R2 and history; reload restores warning only for matching draft", async () => {
  // 1) Normal clean draft -> no partial warning -> direct proceed
  const cleanNotice = "검색 조건을 확인해 주세요.";
  assert.equal(
    extractPartialExtractionWarning(HANDOFF_PARTIAL_RESPONSE.draft, cleanNotice),
    null
  );
  assert.equal(
    evaluateLiveConfirmGate({
      hasRequiredUnverifiable: false,
      hasPartialWarning: false,
      hasExistingPool: false,
      scopeType: "initial",
    }),
    "proceed"
  );

  // 2) Draft-less response in R2 ("그중 산업체 경력이 5년 이상인 지원자") -> no warning, R2 & history preserved
  const cid = M2_OPENAPI_IDS.CONVERSATION_ID;
  const mock = createM2MockClient({
    initialConversations: { [cid]: createOpenApiExampleSeed() },
  });
  let conv = {
    id: cid,
    isLive: true,
    criteriaVersion: 2,
    candidateVersion: 1,
    rootResultId: M2_OPENAPI_IDS.R1_ID,
    activeResultId: M2_OPENAPI_IDS.R2_ID,
    selectionRevision: 2,
    pendingSearch: null,
    historyNextCursor: null,
    liveDraft: null,
    partialDraftWarning: null,
    liveConfirmed: null,
    liveResult: null,
    liveResults: [],
    nextSearchScope: createInitialScope(),
    liveCursorStack: [null],
    livePageIndex: 0,
  };
  conv = applyHistoryResponse(conv, await mock.listSearchResults(cid));
  conv = applyLiveSearchResult(
    conv,
    normalizeLiveResult(await mock.getSearchResult(cid, M2_OPENAPI_IDS.R2_ID)),
    { preserveScope: true }
  );

  // Message response has draft: null
  const noDraftWarning = extractPartialExtractionWarning(
    null,
    "산업체 경력 조건은 넣지 못했습니다: 원문에서 확인하지 못했습니다."
  );
  assert.equal(noDraftWarning, null);
  assert.equal(conv.liveResult.resultId, M2_OPENAPI_IDS.R2_ID);
  assert.equal(conv.liveResults.length, 3);

  // 3) Reload restores warning from server messages for the same draft_id without Web Storage
  const messages = [
    { id: "m1", role: "user", text: "최근 2년간 SCIE 제1저자 논문이 있고 대학 경력도 1년 이상인 사람" },
    { id: "m2", role: "assistant", text: HANDOFF_PARTIAL_RESPONSE.assistant_content },
  ];
  const restored = restorePartialExtractionWarning(HANDOFF_PARTIAL_RESPONSE.draft, messages);
  assert.deepEqual(restored, {
    draftId: HANDOFF_PARTIAL_RESPONSE.draft.draft_id,
    notice: HANDOFF_PARTIAL_RESPONSE.assistant_content,
  });

  // Different draft_id never inherits previous draft's warning
  const otherDraft = {
    ...HANDOFF_PARTIAL_RESPONSE.draft,
    draft_id: "00000000-0000-4000-8000-000000000099",
  };
  assert.equal(
    getActivePartialWarning({ liveDraft: otherDraft, partialDraftWarning: restored }),
    null
  );

  // Intervening general-chat assistant message (no new draft) MUST NOT lose the active partial draft warning on reload (P2)
  const messagesWithInterveningGeneral = [
    ...messages,
    { id: "m2b", role: "user", text: "채용 절차 알려줘" },
    { id: "m2c", role: "assistant", text: "채용 절차는 서류 심사 후 면접 순으로 진행됩니다." },
  ];
  assert.deepEqual(
    restorePartialExtractionWarning(HANDOFF_PARTIAL_RESPONSE.draft, messagesWithInterveningGeneral),
    {
      draftId: HANDOFF_PARTIAL_RESPONSE.draft.draft_id,
      notice: HANDOFF_PARTIAL_RESPONSE.assistant_content,
    }
  );

  // Latest draft-creating assistant message without omission does not falsely restore older notice
  const laterNormalMessages = [
    ...messages,
    { id: "m3", role: "user", text: "대학 경력이 1년 이상인 지원자" },
    { id: "m4", role: "assistant", text: "검색 조건을 확인해 주세요." },
  ];
  assert.equal(
    restorePartialExtractionWarning(otherDraft, laterNormalMessages),
    null
  );
});
