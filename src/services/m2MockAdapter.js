/**
 * Development & test mock adapter for Flash21 M2 API (M2.openapi.json v0.1.0-draft).
 *
 * Strictly separated from live HTTP calls in `src/services/api.js`:
 * - Enabled ONLY when explicitly requested (`mode: "mock"` or `VITE_M2_API_MODE=mock`).
 * - NEVER used as an automatic fallback when live backend requests fail.
 * - Uses the exact schemas and examples from `M2.openapi.json` (`History`, `Confirmation`,
 *   `ResultPage`, `State`, `Error`).
 */

import { ApiError } from "./api.js";

export const M2_OPENAPI_IDS = {
  CONVERSATION_ID: "00000000-0000-4000-8000-000000000010",
  DRAFT_ID: "00000000-0000-4000-8000-000000000009",
  REQUEST_ID: "00000000-0000-4000-8000-000000000008",
  R1_ID: "00000000-0000-4000-8000-000000000001",
  R2_ID: "00000000-0000-4000-8000-000000000002",
  R3_ID: "00000000-0000-4000-8000-000000000003",
  R4_ID: "00000000-0000-4000-8000-000000000004",
  R5_ID: "00000000-0000-4000-8000-000000000005",
};

const ALL_MOCK_ROWS = {
  "1": {
    application_id: "1",
    research_field: "인공지능",
    evidence: [
      { id: "p1", type: "profile", title: "연구 분야 · 인공지능", criterion_id: "k1" },
    ],
    matched_preferred: [],
  },
  "2": {
    application_id: "2",
    research_field: "로봇",
    evidence: [
      { id: "p2", type: "profile", title: "연구 분야 · 로봇", criterion_id: "f1" },
    ],
    matched_preferred: [],
  },
  "3": {
    application_id: "3",
    research_field: "로봇",
    evidence: [
      { id: "p3", type: "profile", title: "연구 분야 · 로봇", criterion_id: "f1" },
    ],
    matched_preferred: [],
  },
  "4": {
    application_id: "4",
    research_field: "로봇",
    evidence: [
      { id: "p4", type: "profile", title: "연구 분야 · 로봇", criterion_id: "f1" },
    ],
    matched_preferred: [],
  },
};

function deepClone(value) {
  return JSON.parse(JSON.stringify(value));
}

function makeUuid(seq) {
  const hex = String(seq).padStart(12, "0");
  return `00000000-0000-4000-8000-${hex}`;
}

function normalizeScope(scope) {
  if (!scope || scope.type === "initial") {
    return { type: "initial" };
  }
  if (scope.type === "base") {
    return { type: "base", candidate_version: Number(scope.candidate_version) };
  }
  if (scope.type === "result") {
    return {
      type: "result",
      candidate_version: Number(scope.candidate_version),
      result_id: String(scope.result_id),
    };
  }
  return scope;
}

function makeOpenApiError({ status, code, message = "요청을 처리하지 못했습니다.", retryable = false, idempotencyKey = null }) {
  return new ApiError({
    status,
    code,
    message,
    retryable,
    requestId: M2_OPENAPI_IDS.REQUEST_ID,
    idempotencyKey,
  });
}

/**
 * OpenAPI example seed matching M2_API.md Section 3 (R1 -> R2 -> R3).
 */
export function createOpenApiExampleSeed() {
  const r1Criteria = {
    as_of: "2026-12-31",
    required: {
      op: "and",
      items: [
        { id: "k1", field: "scie_first_author_count", operator: "gte", value: 1, years: 2 },
      ],
    },
    preferred: [],
  };
  const r2Criteria = {
    as_of: "2026-12-31",
    required: {
      op: "and",
      items: [{ id: "f0", field: "scie_first_author_count", operator: "gte", value: 2, years: 2 }],
    },
    preferred: [],
  };
  const r3Criteria = {
    as_of: "2026-12-31",
    required: {
      op: "and",
      items: [{ id: "f1", field: "research_field", operator: "eq", value: "로봇" }],
    },
    preferred: [],
  };

  return {
    candidate_version: 1,
    root_result_id: M2_OPENAPI_IDS.R1_ID,
    active_result_id: M2_OPENAPI_IDS.R3_ID,
    selection_revision: 3,
    criteria_version: 3,
    result_seq: 3,
    pending_search: null,
    results: [
      {
        result_id: M2_OPENAPI_IDS.R1_ID,
        label: "R1",
        source: "database",
        criteria_version: 1,
        candidate_version: 1,
        base_result_id: null,
        scope: { type: "initial" },
        criteria: r1Criteria,
        all_ids: ["1", "2", "3"],
        unverifiable: [],
      },
      {
        result_id: M2_OPENAPI_IDS.R2_ID,
        label: "R2",
        source: "database",
        criteria_version: 2,
        candidate_version: 1,
        base_result_id: M2_OPENAPI_IDS.R1_ID,
        scope: { type: "base", candidate_version: 1 },
        criteria: r2Criteria,
        all_ids: ["1", "2"],
        unverifiable: [],
      },
      {
        result_id: M2_OPENAPI_IDS.R3_ID,
        label: "R3",
        source: "database",
        criteria_version: 3,
        candidate_version: 1,
        base_result_id: M2_OPENAPI_IDS.R2_ID,
        scope: {
          type: "result",
          candidate_version: 1,
          result_id: M2_OPENAPI_IDS.R2_ID,
        },
        criteria: r3Criteria,
        all_ids: ["2"],
        unverifiable: [],
      },
    ],
  };
}

/**
 * Create a stateful in-memory M2 mock client implementing the 5 OpenAPI endpoints:
 * - listSearchResults   (GET  /api/conversations/{cid}/results)
 * - confirmCriteria     (POST /api/conversations/{cid}/criteria/confirm)
 * - runSearch           (POST /api/conversations/{cid}/search)
 * - getSearchResult     (GET  /api/conversations/{cid}/results/{rid})
 * - selectSearchResult  (POST /api/conversations/{cid}/result-selection)
 */
export function createM2MockClient({
  initialConversations = {},
  source = "database",
  faultQueue = [],
  resolveFilterIds = null,
} = {}) {
  const store = new Map();
  const idempotencyStore = new Map();
  const faults = [...faultQueue];

  for (const [cid, seed] of Object.entries(initialConversations)) {
    store.set(cid, deepClone(seed));
  }

  function ensureConv(cid) {
    if (!store.has(cid)) {
      store.set(cid, {
        candidate_version: null,
        root_result_id: null,
        active_result_id: null,
        selection_revision: 0,
        criteria_version: 0,
        result_seq: 0,
        pending_search: null,
        confirmed_map: {},
        results: [],
      });
    }
    const conv = store.get(cid);
    if (!conv.confirmed_map) conv.confirmed_map = {};
    return conv;
  }

  function checkIdempotency(opKey, idempotencyKey, body) {
    if (!idempotencyKey) return null;
    const mapKey = `${opKey}:${idempotencyKey}`;
    const bodySig = JSON.stringify(body);
    if (idempotencyStore.has(mapKey)) {
      const saved = idempotencyStore.get(mapKey);
      if (saved.bodySig !== bodySig) {
        throw makeOpenApiError({
          status: 409,
          code: "IDEMPOTENCY_CONFLICT",
          message: "같은 요청 키에 다른 내용이 전달되었습니다.",
          retryable: false,
          idempotencyKey,
        });
      }
      return deepClone(saved.response);
    }
    return { mapKey, bodySig };
  }

  function saveIdempotency(slot, response) {
    if (slot && slot.mapKey) {
      idempotencyStore.set(slot.mapKey, {
        bodySig: slot.bodySig,
        response: deepClone(response),
      });
    }
  }

  function maybeConsumeFault(op, idempotencyKey) {
    const idx = faults.findIndex((f) => !f.op || f.op === op);
    if (idx < 0) return;
    const [fault] = faults.splice(idx, 1);
    throw makeOpenApiError({
      status: fault.status ?? 503,
      code: fault.code ?? "SEARCH_UNAVAILABLE",
      message: fault.message ?? "요청을 처리하지 못했습니다.",
      retryable: fault.retryable ?? [503, 504].includes(fault.status ?? 503),
      idempotencyKey,
    });
  }

  function buildResultPage(record, { limit = 20, cursor = null } = {}) {
    const offset = cursor ? Number.parseInt(String(cursor).split(":").pop() || "0", 10) : 0;
    const safeOffset = Number.isFinite(offset) && offset >= 0 ? offset : 0;
    const sliceIds = record.all_ids.slice(safeOffset, safeOffset + limit);
    const nextOffset = safeOffset + sliceIds.length;
    const nextCursor =
      nextOffset < record.all_ids.length ? `${record.result_id}:${nextOffset}` : null;

    return {
      result_id: record.result_id,
      label: record.label,
      source: record.source,
      criteria_version: record.criteria_version,
      candidate_version: record.candidate_version,
      base_result_id: record.base_result_id,
      scope: deepClone(record.scope),
      total: record.all_ids.length,
      unverifiable_total: new Set(
        (record.unverifiable || [])
          .filter((u) => u.application_id != null)
          .map((u) => u.application_id)
      ).size,
      criteria: deepClone(record.criteria),
      items: sliceIds.map((id) =>
        deepClone(
          ALL_MOCK_ROWS[id] || {
            application_id: String(id),
            research_field: null,
            evidence: [{ id: `ev-${id}`, type: "profile", title: `지원서 ${id}`, criterion_id: "k1" }],
            matched_preferred: [],
          }
        )
      ),
      unverifiable: deepClone(record.unverifiable || []),
      next_cursor: nextCursor,
    };
  }

  function toEntry(record) {
    return {
      result_id: record.result_id,
      label: record.label,
      source: record.source,
      criteria_version: record.criteria_version,
      candidate_version: record.candidate_version,
      base_result_id: record.base_result_id,
      scope: deepClone(record.scope),
      total: record.all_ids.length,
      unverifiable_total: new Set(
        (record.unverifiable || [])
          .filter((u) => u.application_id != null)
          .map((u) => u.application_id)
      ).size,
    };
  }

  return {
    mode: "mock",

    async listSearchResults(cid, { limit = 20, cursor = null } = {}) {
      maybeConsumeFault("listSearchResults", null);
      const conv = ensureConv(cid);
      const ordered = [...conv.results].reverse(); // newest first (R3, R2, R1)
      const offset = cursor ? Number.parseInt(String(cursor).split(":").pop() || "0", 10) : 0;
      const safeOffset = Number.isFinite(offset) && offset >= 0 ? offset : 0;
      const pageItems = ordered.slice(safeOffset, safeOffset + limit).map(toEntry);
      const nextOffset = safeOffset + pageItems.length;

      return {
        candidate_version: conv.candidate_version,
        root_result_id: conv.root_result_id,
        active_result_id: conv.active_result_id,
        selection_revision: conv.selection_revision,
        items: pageItems,
        pending_search: conv.pending_search ? deepClone(conv.pending_search) : null,
        next_cursor: nextOffset < ordered.length ? `${cid}:${nextOffset}` : null,
      };
    },

    async confirmCriteria(cid, { draftId, revision, scope, idempotencyKey, criteriaSnapshot = null }) {
      const normalizedScope = normalizeScope(scope);
      const body = { draft_id: draftId, revision, scope: normalizedScope };
      const idem = checkIdempotency(`confirm:${cid}`, idempotencyKey, body);
      if (idem && !idem.mapKey) return idem;
      maybeConsumeFault("confirmCriteria", idempotencyKey);

      const conv = ensureConv(cid);

      if (normalizedScope.type === "base") {
        if (conv.candidate_version === null || normalizedScope.candidate_version !== conv.candidate_version) {
          throw makeOpenApiError({
            status: 409,
            code: "STALE_VERSION",
            message: "검색 범위와 조건을 다시 확인해 주세요.",
            retryable: false,
            idempotencyKey,
          });
        }
      } else if (normalizedScope.type === "result") {
        const parent = conv.results.find(
          (r) =>
            r.result_id === normalizedScope.result_id &&
            r.candidate_version === normalizedScope.candidate_version
        );
        if (!parent || normalizedScope.candidate_version !== conv.candidate_version) {
          throw makeOpenApiError({
            status: 409,
            code: "STALE_VERSION",
            message: "검색 범위와 조건을 다시 확인해 주세요.",
            retryable: false,
            idempotencyKey,
          });
        }
      }

      conv.criteria_version += 1;
      const criteriaVersion = conv.criteria_version;
      conv.confirmed_map[criteriaVersion] = {
        scope: normalizedScope,
        criteria: criteriaSnapshot
          ? deepClone(criteriaSnapshot)
          : {
              as_of: "2026-12-31",
              required: {
                op: "and",
                items: [{ id: "f1", field: "research_field", operator: "eq", value: "로봇" }],
              },
              preferred: [],
            },
      };
      conv.pending_search = {
        criteria_version: criteriaVersion,
        scope: deepClone(normalizedScope),
        limit: 20,
      };

      const response = {
        criteria_version: criteriaVersion,
        candidate_version: conv.candidate_version,
        search_required: true,
        scope: deepClone(normalizedScope),
      };
      saveIdempotency(idem, response);
      return response;
    },

    async runSearch(cid, { criteriaVersion, scope = { type: "initial" }, limit = 20, idempotencyKey }) {
      const normalizedScope = normalizeScope(scope);
      const body = { criteria_version: criteriaVersion, scope: normalizedScope, limit };
      const idem = checkIdempotency(`search:${cid}`, idempotencyKey, body);
      if (idem && !idem.mapKey) return idem;
      maybeConsumeFault("runSearch", idempotencyKey);

      const conv = ensureConv(cid);
      const confirmed = conv.confirmed_map[criteriaVersion];
      if (
        !confirmed ||
        criteriaVersion !== conv.criteria_version ||
        JSON.stringify(confirmed.scope) !== JSON.stringify(normalizedScope)
      ) {
        throw makeOpenApiError({
          status: 409,
          code: "STALE_VERSION",
          message: "검색 범위와 조건을 다시 확인해 주세요.",
          retryable: false,
          idempotencyKey,
        });
      }

      // If already executed for this criteria_version, return saved first page without changing active tab
      const existing = conv.results.find((r) => r.criteria_version === criteriaVersion);
      if (existing) {
        const replay = buildResultPage(existing, { limit });
        saveIdempotency(idem, replay);
        return replay;
      }

      let allowedIds;
      let nextCandidateVersion = conv.candidate_version;
      let baseResultId = null;

      if (normalizedScope.type === "initial") {
        nextCandidateVersion = (conv.candidate_version || 0) + 1;
        allowedIds = null; // unrestricted initial pool
      } else {
        const root = conv.results.find((r) => r.result_id === conv.root_result_id);
        if (!root || normalizedScope.candidate_version !== conv.candidate_version) {
          throw makeOpenApiError({
            status: 409,
            code: "STALE_VERSION",
            message: "검색 범위와 조건을 다시 확인해 주세요.",
            retryable: false,
            idempotencyKey,
          });
        }
        if (normalizedScope.type === "base") {
          allowedIds = [...root.all_ids];
          baseResultId = root.result_id;
        } else {
          const parent = conv.results.find(
            (r) =>
              r.result_id === normalizedScope.result_id &&
              r.candidate_version === conv.candidate_version
          );
          if (!parent) {
            throw makeOpenApiError({
              status: 409,
              code: "STALE_VERSION",
              message: "검색 범위와 조건을 다시 확인해 주세요.",
              retryable: false,
              idempotencyKey,
            });
          }
          const rootSet = new Set(root.all_ids);
          allowedIds = parent.all_ids.filter((id) => rootSet.has(id));
          baseResultId = parent.result_id;
        }
      }

      // Compute matched IDs (simulating C-06 server-side scope enforcement)
      let matchedIds;
      if (typeof resolveFilterIds === "function") {
        const rawMatches = resolveFilterIds({
          criteria: confirmed.criteria,
          scope: normalizedScope,
          criteriaVersion,
          candidateVersion: nextCandidateVersion,
        });
        if (allowedIds === null) {
          matchedIds = [...rawMatches];
        } else {
          const allowedSet = new Set(allowedIds);
          matchedIds = rawMatches.filter((id) => allowedSet.has(id));
        }
      } else if (allowedIds === null) {
        matchedIds = ["1", "2", "3"];
      } else {
        // Default regression filter {2, 3, 4} intersected with allowedIds
        const allowedSet = new Set(allowedIds);
        matchedIds = ["2", "3", "4"].filter((id) => allowedSet.has(id));
      }

      conv.result_seq += 1;
      const resultId = makeUuid(conv.result_seq);
      const record = {
        result_id: resultId,
        label: `R${conv.result_seq}`,
        source,
        criteria_version: criteriaVersion,
        candidate_version: nextCandidateVersion,
        base_result_id: baseResultId,
        scope: deepClone(normalizedScope),
        criteria: deepClone(confirmed.criteria),
        all_ids: matchedIds,
        unverifiable: [],
      };

      conv.results.push(record);
      conv.candidate_version = nextCandidateVersion;
      if (normalizedScope.type === "initial") {
        conv.root_result_id = resultId;
      }
      conv.active_result_id = resultId;
      conv.selection_revision += 1;
      conv.pending_search = null;

      const page = buildResultPage(record, { limit });
      saveIdempotency(idem, page);
      return page;
    },

    async getSearchResult(cid, resultId, { limit = 20, cursor = null } = {}) {
      maybeConsumeFault("getSearchResult", null);
      const conv = ensureConv(cid);
      const record = conv.results.find((r) => r.result_id === String(resultId));
      if (!record) {
        throw makeOpenApiError({
          status: 404,
          code: "NOT_FOUND",
          message: "요청한 심사 대화나 결과를 찾을 수 없습니다.",
          retryable: false,
        });
      }
      return buildResultPage(record, { limit, cursor });
    },

    async selectSearchResult(cid, { selectionRevision, target, idempotencyKey }) {
      const normalizedTarget = normalizeScope(target);
      const body = { selection_revision: selectionRevision, target: normalizedTarget };
      const idem = checkIdempotency(`select:${cid}`, idempotencyKey, body);
      if (idem && !idem.mapKey) return idem;
      maybeConsumeFault("selectSearchResult", idempotencyKey);

      const conv = ensureConv(cid);
      if (
        selectionRevision !== conv.selection_revision ||
        conv.candidate_version === null ||
        normalizedTarget.candidate_version !== conv.candidate_version
      ) {
        throw makeOpenApiError({
          status: 409,
          code: "STALE_VERSION",
          message: "검색 범위와 조건을 다시 확인해 주세요.",
          retryable: false,
          idempotencyKey,
        });
      }

      let nextActiveId = conv.root_result_id;
      if (normalizedTarget.type === "result") {
        const found = conv.results.find(
          (r) =>
            r.result_id === normalizedTarget.result_id &&
            r.candidate_version === conv.candidate_version
        );
        if (!found) {
          throw makeOpenApiError({
            status: 404,
            code: "NOT_FOUND",
            message: "요청한 심사 대화나 결과를 찾을 수 없습니다.",
            retryable: false,
            idempotencyKey,
          });
        }
        nextActiveId = found.result_id;
      }

      if (nextActiveId !== conv.active_result_id) {
        conv.active_result_id = nextActiveId;
        conv.selection_revision += 1;
      }

      const state = {
        candidate_version: conv.candidate_version,
        root_result_id: conv.root_result_id,
        active_result_id: conv.active_result_id,
        selection_revision: conv.selection_revision,
      };
      saveIdempotency(idem, state);
      return state;
    },
  };
}
