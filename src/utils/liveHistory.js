/**
 * Pure M2 live conversation history, scope, selection, and retry helpers
 * aligned with `M2.openapi.json` (v0.1.0-draft) and `M2_API.md`.
 *
 * Strictly stays inside A's frontend state boundary:
 * - Never re-filters or recalculates eligibility on the client.
 * - Treats `resultId` (UUID) as the canonical tab/API identifier and `label` (R1/R2) as display-only.
 * - Separates currently viewed result (`viewedResultId` / `liveResult.resultId`) from
 *   server-selected active result (`activeResultId`) and next confirm scope (`nextSearchScope`).
 * - Supports read-only viewing of older `candidate_version` results via GET without changing selection.
 */

export function createInitialScope() {
  return { type: "initial" };
}

export function createBasePoolScope(candidateVersion = null) {
  if (candidateVersion == null) {
    return createInitialScope();
  }
  return {
    type: "base",
    candidate_version: Number(candidateVersion),
  };
}

export function createResultScope(candidateVersion, resultId) {
  if (candidateVersion == null || !resultId) {
    return createBasePoolScope(candidateVersion);
  }
  return {
    type: "result",
    candidate_version: Number(candidateVersion),
    result_id: String(resultId),
  };
}

export function deriveScopeFromSelection({
  candidateVersion,
  rootResultId,
  activeResultId,
}) {
  if (candidateVersion == null) {
    return createInitialScope();
  }
  if (!activeResultId || activeResultId === rootResultId) {
    return createBasePoolScope(candidateVersion);
  }
  return createResultScope(candidateVersion, activeResultId);
}

export function isReadOnlyHistoryEntry(entry, currentCandidateVersion) {
  if (!entry || currentCandidateVersion == null || entry.candidateVersion == null) {
    return false;
  }
  return Number(entry.candidateVersion) !== Number(currentCandidateVersion);
}

export function normalizeHistoryEntry(raw) {
  if (!raw || !raw.result_id) return null;
  return {
    resultId: String(raw.result_id),
    label: raw.label || "R1",
    source: raw.source ?? null,
    intent: raw.intent ?? null,
    criteriaVersion: raw.criteria_version ?? null,
    candidateVersion: raw.candidate_version ?? null,
    baseResultId: raw.base_result_id != null ? String(raw.base_result_id) : null,
    scope: raw.scope ?? null,
    totalCount: Number(raw.total ?? 0),
    unverifiableTotal: Number(raw.unverifiable_total ?? 0),
    criteria: raw.criteria ?? null,
  };
}

export function toHistoryEntry(normalizedResult) {
  if (!normalizedResult || !normalizedResult.resultId) return null;
  return {
    resultId: String(normalizedResult.resultId),
    label: normalizedResult.label || "R1",
    source: normalizedResult.source ?? null,
    intent: normalizedResult.intent ?? null,
    criteriaVersion: normalizedResult.criteriaVersion ?? null,
    candidateVersion: normalizedResult.candidateVersion ?? null,
    baseResultId: normalizedResult.baseResultId ?? null,
    scope: normalizedResult.scope ?? null,
    totalCount: Number(normalizedResult.totalCount ?? normalizedResult.rows?.length ?? 0),
    unverifiableTotal: Number(
      normalizedResult.unverifiableTotal ?? normalizedResult.unverifiable?.length ?? 0
    ),
    criteria: normalizedResult.criteria ?? null,
  };
}

/**
 * Apply `GET /api/conversations/{cid}/results` (`History`) to conversation state.
 * - `append: false` (default): replaces list and syncs server selection & `pendingSearch`.
 * - `append: true` ("이전 결과 더보기"): appends older entries deduplicated by `resultId`
 *   in server order while preserving current selection, scope, displayed result, and applicant pagination.
 */
export function applyHistoryResponse(conv, history, { append = false } = {}) {
  if (!conv || !history) return conv;

  const prevById = new Map(
    (conv.liveResults || []).map((item) => [item.resultId, item])
  );
  const incoming = (history.items || [])
    .map(normalizeHistoryEntry)
    .filter(Boolean)
    .map((entry) => {
      const prev = prevById.get(entry.resultId);
      return prev ? { ...prev, ...entry, criteria: entry.criteria || prev.criteria } : entry;
    });

  if (append) {
    const seen = new Set((conv.liveResults || []).map((i) => i.resultId));
    const appended = [
      ...(conv.liveResults || []),
      ...incoming.filter((i) => !seen.has(i.resultId)),
    ];
    return {
      ...conv,
      historyNextCursor: history.next_cursor ?? null,
      liveResults: appended,
    };
  }

  const candidateVersion = history.candidate_version ?? null;
  const rootResultId = history.root_result_id ?? null;
  const activeResultId = history.active_result_id ?? null;

  return {
    ...conv,
    candidateVersion,
    rootResultId,
    activeResultId,
    selectionRevision: Number(history.selection_revision ?? 0),
    pendingSearch: history.pending_search ?? null,
    historyNextCursor: history.next_cursor ?? null,
    liveResults: incoming,
    nextSearchScope: deriveScopeFromSelection({
      candidateVersion,
      rootResultId,
      activeResultId,
    }),
  };
}

/**
 * Apply `POST /api/conversations/{cid}/result-selection` (`State`) to conversation state.
 */
export function applySelectionState(conv, state) {
  if (!conv || !state) return conv;
  const candidateVersion = state.candidate_version ?? null;
  const rootResultId = state.root_result_id ?? null;
  const activeResultId = state.active_result_id ?? null;

  return {
    ...conv,
    candidateVersion,
    rootResultId,
    activeResultId,
    selectionRevision: Number(state.selection_revision ?? conv.selectionRevision ?? 0),
    nextSearchScope: deriveScopeFromSelection({
      candidateVersion,
      rootResultId,
      activeResultId,
    }),
  };
}

/**
 * Upsert a normalized `ResultPage` (`POST /search` or `GET /results/{rid}`) into conversation state.
 * - `isNewSearch: true`: clears `pendingSearch` and updates `criteriaVersion` (only when a new
 *   `POST /search` actually succeeded).
 * - `isNewSearch: false` (default — hydration, tab switch, page fetch, read-only view): preserves
 *   `pendingSearch` and never overwrites a newer confirmed `criteriaVersion` with an older result's version.
 * - `isReadOnlyView: true`: only updates the currently displayed `liveResult` (and caches criteria),
 *   without changing `activeResultId`, `candidateVersion`, `rootResultId`, or `nextSearchScope`.
 * - `isPageFetch: true`: preserves `nextSearchScope` and `activeResultId`.
 * - Deduplicates `liveResults` by `resultId` (UUID) so retries/re-fetches never create duplicate tabs.
 */
export function applyLiveSearchResult(
  conv,
  normalizedResult,
  {
    isNewSearch = false,
    isPageFetch = false,
    isReadOnlyView = false,
    preserveScope = false,
    cursorStack = null,
    pageIndex = null,
  } = {}
) {
  if (!conv || !normalizedResult) return conv;

  const entry = toHistoryEntry(normalizedResult);
  const existingHistory = conv.liveResults || [];
  let nextHistory = existingHistory;

  if (entry) {
    const idx = existingHistory.findIndex((item) => item.resultId === entry.resultId);
    if (idx >= 0) {
      nextHistory = existingHistory.map((item, i) =>
        i === idx
          ? {
              ...item,
              ...entry,
              criteria: entry.criteria || item.criteria,
            }
          : item
      );
    } else if (isNewSearch || existingHistory.length === 0) {
      // Only prepend genuinely new search results (or initial M1 fallback when history is empty).
      // Older hydrated active results outside history page 1 must not be prepended ahead of newest items.
      nextHistory = [entry, ...existingHistory];
    }
  }

  if (isReadOnlyView) {
    return {
      ...conv,
      liveResult: normalizedResult,
      liveResults: nextHistory,
      liveCursorStack: cursorStack ?? [null],
      livePageIndex: pageIndex ?? 0,
    };
  }

  const incomingCandidateVersion = normalizedResult.candidateVersion ?? null;
  const nextCandidateVersion = incomingCandidateVersion ?? conv.candidateVersion ?? null;
  const isNewRoot =
    normalizedResult.scope?.type === "initial" ||
    (normalizedResult.baseResultId === null &&
      (conv.rootResultId == null ||
        (incomingCandidateVersion != null &&
          conv.candidateVersion != null &&
          incomingCandidateVersion !== conv.candidateVersion)));
  const nextRootResultId =
    isNewRoot && entry ? entry.resultId : conv.rootResultId ?? (entry ? entry.resultId : null);
  const nextActiveResultId = entry ? entry.resultId : conv.activeResultId;

  let nextScope = conv.nextSearchScope || createInitialScope();
  if (!isPageFetch && !preserveScope && entry) {
    nextScope = deriveScopeFromSelection({
      candidateVersion: nextCandidateVersion,
      rootResultId: nextRootResultId,
      activeResultId: nextActiveResultId,
    });
  }

  const nextCriteriaVersion = isNewSearch
    ? (normalizedResult.criteriaVersion ?? conv.criteriaVersion ?? null)
    : (conv.criteriaVersion ?? normalizedResult.criteriaVersion ?? null);

  return {
    ...conv,
    criteriaVersion: nextCriteriaVersion,
    candidateVersion: nextCandidateVersion,
    rootResultId: nextRootResultId,
    activeResultId: nextActiveResultId,
    pendingSearch: isNewSearch ? null : (conv.pendingSearch ?? null),
    liveResult: normalizedResult,
    liveResults: nextHistory,
    nextSearchScope: nextScope,
    liveCursorStack: cursorStack ?? (isPageFetch ? conv.liveCursorStack : [null]),
    livePageIndex: pageIndex ?? (isPageFetch ? conv.livePageIndex : 0),
  };
}

/**
 * Cancel an unconfirmed criteria draft without touching confirmed criteria,
 * candidateVersion, result history tabs, activeResultId, or nextSearchScope.
 */
export function applyCancelCriteriaDraft(conv) {
  if (!conv) return conv;
  return {
    ...conv,
    liveDraft: null,
    partialDraftWarning: null,
  };
}

export const PARTIAL_OMISSION_MARKER = "조건은 넣지 못했습니다";

/**
 * Detect explicit partial-extraction omission notice from backend `assistant_content`
 * strictly when a draft was created alongside the explicit omission phrase.
 */
export function extractPartialExtractionWarning(draft, assistantContent) {
  if (!draft || !draft.draft_id || typeof assistantContent !== "string") {
    return null;
  }
  const trimmed = assistantContent.trim();
  if (!trimmed || !trimmed.includes(PARTIAL_OMISSION_MARKER)) {
    return null;
  }
  return {
    draftId: String(draft.draft_id),
    notice: trimmed,
  };
}

const DRAFT_CREATED_MARKERS = [
  PARTIAL_OMISSION_MARKER,
  "검색 조건을 확인해 주세요",
  "채용 조건 초안을 추출했습니다",
];

/**
 * Restore partial-extraction warning on reload/conversation switch from server messages
 * without writing any prompt or applicant data to Web Storage.
 * Scans backward to the most recent draft-creating assistant message (skipping intervening
 * general-chat replies that did not create a new draft), and stops there so an older
 * canceled draft's notice is never falsely resurrected.
 */
export function restorePartialExtractionWarning(draft, messages, existingWarning = null) {
  if (!draft || !draft.draft_id) return null;
  const draftId = String(draft.draft_id);
  if (typeof draft.omitted_notice === "string" && draft.omitted_notice.trim()) {
    return { draftId, notice: draft.omitted_notice.trim() };
  }
  if (existingWarning && existingWarning.draftId === draftId) {
    return existingWarning;
  }
  if (!Array.isArray(messages) || messages.length === 0) return null;

  if (draft.assistant_message_id) {
    const matched = messages.find(
      (msg) => msg && String(msg.id ?? msg.message_id) === String(draft.assistant_message_id)
    );
    if (matched) {
      return extractPartialExtractionWarning(draft, matched.text ?? matched.content ?? "");
    }
  }

  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (!msg || msg.role !== "assistant") continue;
    const text = String(msg.text ?? msg.content ?? "");
    if (DRAFT_CREATED_MARKERS.some((marker) => text.includes(marker))) {
      return extractPartialExtractionWarning(draft, text);
    }
  }
  return null;
}

/**
 * Return the active partial-extraction warning ONLY when it belongs to the current draft_id.
 */
export function getActivePartialWarning(conv) {
  const draftId = conv?.liveDraft?.draft_id;
  const warning = conv?.partialDraftWarning;
  if (!draftId || !warning || warning.draftId !== String(draftId)) {
    return null;
  }
  return warning;
}

/**
 * Evaluate confirm gate order for LiveCriteriaCard:
 * 1) Required unverifiable block can NEVER be bypassed.
 * 2) Partial-extraction warning requires explicit one-time confirmation per (draft_id, revision, scope).
 * 3) Replacing an existing base pool (`initial`) requires rebuild confirmation.
 */
export function evaluateLiveConfirmGate({
  hasRequiredUnverifiable = false,
  hasPartialWarning = false,
  hasExistingPool = false,
  scopeType = "initial",
  approvedPartialKey = null,
  currentApprovalKey = "",
  confirmedRebuild = false,
}) {
  if (hasRequiredUnverifiable) {
    return "blocked_unverifiable";
  }
  if (hasPartialWarning && approvedPartialKey !== currentApprovalKey) {
    return "need_partial_reconfirm";
  }
  if (hasExistingPool && scopeType === "initial" && !confirmedRebuild) {
    return "need_rebuild_confirm";
  }
  return "proceed";
}

/**
 * Build explicit confirm scope options per `M2_API.md` Section 2.
 * Scope type is never silently decided by LLM when a base pool already exists.
 */
export function buildConfirmScopeOptions(conv) {
  const candVer = conv?.candidateVersion ?? null;
  if (candVer == null) {
    return [
      {
        key: "initial",
        label: "첫 검색 (기본 후보군 생성)",
        cardHint: "전체 조건",
        scope: createInitialScope(),
      },
    ];
  }

  const options = [];
  const activeId = conv?.activeResultId ?? null;
  const rootId = conv?.rootResultId ?? null;
  const activeEntry = activeId
    ? (conv.liveResults || []).find(
        (r) =>
          r.resultId === activeId &&
          Number(r.candidateVersion) === Number(candVer)
      )
    : null;

  if (activeEntry && activeEntry.resultId !== rootId) {
    options.push({
      key: `result:${activeEntry.resultId}`,
      label: `현재 결과 ${activeEntry.label}에서 더 좁히기`,
      cardHint: "추가 조건",
      scope: createResultScope(candVer, activeEntry.resultId),
    });
  }

  options.push({
    key: `base:${candVer}`,
    label: `기본 후보군 v${candVer} 전체에서 추가 조건 적용`,
    cardHint: "추가 조건",
    scope: createBasePoolScope(candVer),
  });

  options.push({
    key: "initial",
    label: "기본 조건 교체 (새 기본 후보군 생성)",
    cardHint: "새 기본 후보군 전체 조건",
    scope: createInitialScope(),
  });

  return options;
}

/**
 * Find the saved criteria snapshot linked to a specific resultId (falls back to confirmed criteria).
 */
export function getCriteriaForResult(conv, resultId) {
  if (!conv) return null;
  if (resultId) {
    const entry = (conv.liveResults || []).find(
      (item) => item.resultId === String(resultId)
    );
    if (entry?.criteria) return entry.criteria;
  }
  return conv.liveResult?.criteria || conv.liveConfirmed || null;
}

/**
 * Format a concise Korean scope summary for banners and badges.
 */
export function formatLiveScopeLabel(conv) {
  if (!conv) return "새 검색 대기";
  const candVer =
    conv.candidateVersion ?? conv.liveResult?.candidateVersion ?? null;
  const scope = conv.nextSearchScope || createInitialScope();

  if (candVer === null) {
    if (conv.liveConfirmed) {
      return `확정 조건 v${conv.liveConfirmed.criteria_version} (후보군 생성 전)`;
    }
    if (conv.liveDraft) return "조건 초안 검토 중";
    return "새 검색 대기";
  }

  if (scope.type === "result" && scope.result_id) {
    const entry = (conv.liveResults || []).find(
      (item) => item.resultId === scope.result_id
    );
    const label = entry?.label || "선택 결과";
    return `${label} 결과 내 좁히기 (기본 후보군 v${candVer})`;
  }

  return `1차 기본 후보군 v${candVer} 기준`;
}

/**
 * Classify retryable errors (502 / 503 / 504 / 409 in-progress / network)
 * for A-06 error & retry banners while preserving previous results and request_id.
 */
export function getRetryGuidance(err) {
  const status = Number(err?.status || 0);
  const code = String(err?.code || "");

  if (status === 502 || code === "INVALID_SEARCH_RESPONSE" || code === "INVALID_AI_RESPONSE") {
    return {
      category: "bad_gateway",
      badge: "502 응답 오류",
      title: "응답 형식 또는 게이트웨이 오류가 발생했습니다",
      detail:
        "기존 검색 결과와 이력은 그대로 유지됩니다. 요청 ID를 확인하거나 재시도 가능 시 같은 요청으로 다시 시도해 주세요.",
      canRetrySameKey: Boolean(err?.retryable),
    };
  }

  if (
    status === 503 ||
    code === "SEARCH_UNAVAILABLE" ||
    code === "CONVERSATION_UNAVAILABLE" ||
    code === "AUTH_UNAVAILABLE"
  ) {
    return {
      category: "service_unavailable",
      badge: "503 서비스 이용 불가",
      title: "서비스에 일시적으로 연결할 수 없습니다",
      detail:
        "기존 검색 결과와 이력은 그대로 유지됩니다. 잠시 후 동일한 요청 키로 해당 단계만 다시 시도해 주세요.",
      canRetrySameKey: Boolean(err?.retryable),
    };
  }

  if (status === 504 || code === "SEARCH_TIMEOUT" || code === "AI_TIMEOUT") {
    return {
      category: "timeout",
      badge: "504 시간 초과",
      title: "요청 처리 시간이 초과되었습니다",
      detail:
        "기존 검색 결과와 이력은 그대로 유지됩니다. 동일한 요청 키로 해당 단계만 다시 시도해 주세요.",
      canRetrySameKey: Boolean(err?.retryable),
    };
  }

  if (status === 409 && code === "REQUEST_IN_PROGRESS") {
    return {
      category: "in_progress",
      badge: "409 처리 중",
      title: "동일한 요청이 아직 처리 중입니다",
      detail: "잠시 후 동일한 요청 키로 다시 확인해 주세요.",
      canRetrySameKey: Boolean(err?.retryable),
    };
  }

  return {
    category: "other",
    badge: status ? `HTTP ${status}` : "연결 오류",
    title: "일시적인 오류가 발생했습니다",
    detail:
      "기존 검색 결과는 그대로 유지됩니다. 동일한 요청 키로 다시 시도할 수 있습니다.",
    canRetrySameKey: Boolean(err?.retryable),
  };
}

/**
 * Execute the M2 tab selection contract (`M2_API.md` Section 3):
 * - Older `candidate_version` results: read-only `GET /results/{rid}` only (never calls `POST /result-selection`).
 * - Current `candidate_version` results: `GET /results/{rid}` FIRST, then `POST /result-selection`.
 *   404 / 409 / 5xx errors from `POST /result-selection` are NEVER swallowed so UI state never diverges from server.
 */
export async function performTabSelection({
  m2Client,
  cid,
  conv,
  resultId,
  limit = 20,
  idempotencyKey,
}) {
  const entry = (conv?.liveResults || []).find((r) => r.resultId === String(resultId));
  const isPastVersion = isReadOnlyHistoryEntry(entry, conv?.candidateVersion);

  const rawResult = await m2Client.getSearchResult(cid, resultId, {
    limit,
    cursor: null,
  });

  if (isPastVersion) {
    return {
      isReadOnlyView: true,
      rawResult,
      selectionState: null,
    };
  }

  const target =
    String(resultId) === String(conv?.rootResultId)
      ? { type: "base", candidate_version: conv.candidateVersion }
      : {
          type: "result",
          candidate_version: conv.candidateVersion,
          result_id: String(resultId),
        };

  const selectionState = await m2Client.selectSearchResult(cid, {
    selectionRevision: conv?.selectionRevision ?? 0,
    target,
    idempotencyKey,
  });

  return {
    isReadOnlyView: false,
    rawResult,
    selectionState,
  };
}
