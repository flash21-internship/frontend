import {
  MOCK_PROFESSORS,
  SAMPLE_UPLOADED_DOC,
  createDefaultCriteria,
} from "../data/mockData.js";

// CSRF 토큰은 localStorage/sessionStorage에 저장하지 않고 메모리에만 보관한다.
let memoryCsrfToken = null;
let unauthorizedHandler = null;

export function setUnauthorizedHandler(handler) {
  unauthorizedHandler = typeof handler === "function" ? handler : null;
}

export function getCsrfTokenForTest() {
  return memoryCsrfToken;
}

export function resetAuthStateForTest() {
  memoryCsrfToken = null;
  unauthorizedHandler = null;
}

export class ApiError extends Error {
  constructor({
    status = 0,
    code = "REQUEST_FAILED",
    message = "요청 처리 중 오류가 발생했습니다.",
    retryable = false,
    retryAfter = null,
    requestId = null,
    idempotencyKey = null,
  }) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.retryable = Boolean(retryable);
    this.retryAfter = retryAfter;
    this.requestId = requestId;
    this.idempotencyKey = idempotencyKey;
  }
}

const ERROR_MESSAGES = {
  UNAUTHENTICATED: "로그인 세션이 만료되었습니다. 다시 로그인해 주세요.",
  FORBIDDEN: "허용되지 않은 요청이거나 보안 검증(CSRF/출처)에 실패했습니다.",
  NOT_FOUND: "요청한 심사 대화나 결과를 찾을 수 없습니다.",
  IDEMPOTENCY_CONFLICT: "같은 요청 키에 다른 내용이 전달되었습니다. 새로 시도해 주세요.",
  REQUEST_IN_PROGRESS: "동일한 요청을 처리하고 있습니다. 잠시 후 다시 시도해 주세요.",
  STALE_VERSION: "조건 초안이 최신 버전으로 변경되었습니다. 최신 내용을 다시 불러옵니다.",
  UNVERIFIABLE_REQUIRED:
    "DB에서 확인할 수 없는 필수 조건이 포함되어 있습니다. 해당 조건을 수정하거나 삭제해 주세요.",
  MOCK_NOT_CONFIGURED:
    "현재 모의 검색 단계에서 지원하지 않는 조건 조합입니다. 상단 예시 조건으로 확인해 주세요.",
  SQL_REJECTED: "검색 조건을 처리할 수 없습니다. 조건을 다시 확인해 주세요.",
  INVALID_SEARCH_RESPONSE:
    "검색 결과 형식을 확인할 수 없습니다. 기존 결과는 유지되며 같은 요청으로 다시 시도할 수 있습니다.",
  INVALID_AI_RESPONSE: "AI 조건 응답 형식을 확인할 수 없습니다. 잠시 후 다시 시도해 주세요.",
  AI_TIMEOUT: "조건 추출 시간이 초과되었습니다. 같은 요청으로 다시 시도해 주세요.",
  SEARCH_TIMEOUT: "검색 시간이 초과되었습니다. 같은 요청으로 다시 시도해 주세요.",
  SEARCH_UNAVAILABLE:
    "검색 DB에 연결할 수 없습니다. 잠시 후 같은 요청으로 다시 시도해 주세요.",
  CONVERSATION_UNAVAILABLE:
    "대화 저장소에 연결할 수 없습니다. 잠시 후 같은 요청으로 다시 시도해 주세요.",
  AUTH_UNAVAILABLE: "인증 저장소를 사용할 수 없습니다. 잠시 후 다시 시도해 주세요.",
  INVALID_INPUT: "입력 형식을 다시 확인해 주세요.",
  HTTP_502:
    "응답 오류가 발생했습니다(502). 기존 결과는 유지되며 같은 요청으로 다시 시도할 수 있습니다.",
  HTTP_503:
    "서비스를 일시적으로 이용할 수 없습니다(503). 기존 결과는 유지되며 잠시 후 같은 요청으로 다시 시도할 수 있습니다.",
  HTTP_504:
    "요청 시간이 초과되었습니다(504). 기존 결과는 유지되며 같은 요청으로 다시 시도할 수 있습니다.",
  NETWORK_ERROR: "서버와 통신할 수 없습니다. 네트워크 상태를 확인한 뒤 다시 시도해 주세요.",
};

export function getApiErrorMessage(err) {
  if (!err) return ERROR_MESSAGES.NETWORK_ERROR;
  if (err.code && ERROR_MESSAGES[err.code]) {
    return ERROR_MESSAGES[err.code];
  }
  if (err.message) return err.message;
  return ERROR_MESSAGES.NETWORK_ERROR;
}

export function createIdempotencyKey() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `idem-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * 상태 변경 요청(POST/PATCH/DELETE)에 CSRF 토큰 및 Idempotency-Key를 자동 첨부하는 공용 fetch
 */
export async function authenticatedFetch(url, options = {}) {
  const { idempotencyKey: explicitKey, ...fetchOptions } = options;
  const method = (fetchOptions.method || "GET").toUpperCase();
  const headers = new Headers(fetchOptions.headers || {});
  let usedIdempotencyKey =
    typeof explicitKey === "string" && explicitKey.trim()
      ? explicitKey.trim()
      : null;

  if (method !== "GET" && method !== "HEAD" && method !== "OPTIONS") {
    if (memoryCsrfToken) {
      headers.set("X-CSRF-Token", memoryCsrfToken);
    }
    if (method === "POST" || method === "PATCH") {
      if (usedIdempotencyKey) {
        headers.set("Idempotency-Key", usedIdempotencyKey);
      } else if (!headers.has("Idempotency-Key")) {
        usedIdempotencyKey = createIdempotencyKey();
        headers.set("Idempotency-Key", usedIdempotencyKey);
      } else {
        usedIdempotencyKey = headers.get("Idempotency-Key");
      }
    }
  }

  let res;
  try {
    res = await fetch(url, {
      ...fetchOptions,
      method,
      headers,
      credentials: "same-origin",
      cache: "no-store",
    });
  } catch {
    throw new ApiError({
      status: 0,
      code: "NETWORK_ERROR",
      message: ERROR_MESSAGES.NETWORK_ERROR,
      retryable: true,
      idempotencyKey: usedIdempotencyKey,
    });
  }

  res._usedIdempotencyKey = usedIdempotencyKey;
  return res;
}

async function requestJson(url, options = {}) {
  const res = await authenticatedFetch(url, options);
  const requestId = res.headers?.get?.("X-Request-ID") || null;
  const retryAfterRaw = res.headers?.get?.("Retry-After");
  const retryAfter = retryAfterRaw ? Number.parseInt(retryAfterRaw, 10) : null;

  if (res.status === 204) {
    return null;
  }

  let parsed = null;
  try {
    parsed = await res.json();
  } catch {
    parsed = null;
  }

  if (res.ok) {
    return parsed;
  }

  const errObj = parsed && typeof parsed.error === "object" ? parsed.error : null;
  const code = errObj?.code || `HTTP_${res.status}`;
  const retryable =
    typeof errObj?.retryable === "boolean"
      ? errObj.retryable
      : [409, 429, 502, 503, 504].includes(res.status) && code !== "IDEMPOTENCY_CONFLICT" && code !== "STALE_VERSION";

  const apiErr = new ApiError({
    status: res.status,
    code,
    message: ERROR_MESSAGES[code] || errObj?.message || `요청 처리에 실패했습니다 (HTTP ${res.status}).`,
    retryable,
    retryAfter: Number.isFinite(retryAfter) ? retryAfter : null,
    requestId: parsed?.request_id || requestId,
    idempotencyKey: res._usedIdempotencyKey || options.idempotencyKey || null,
  });

  if (res.status === 401) {
    memoryCsrfToken = null;
    if (unauthorizedHandler) {
      unauthorizedHandler(apiErr);
    }
  }

  throw apiErr;
}

/**
 * 현재 세션 확인 (backend PR #10: GET /api/auth/me)
 */
export async function fetchCurrentUser() {
  try {
    const res = await fetch("/api/auth/me", {
      credentials: "same-origin",
      cache: "no-store",
    });
    if (res.ok) {
      const data = await res.json();
      memoryCsrfToken = data.csrf_token || null;
      return {
        status: "authenticated",
        user: {
          user_id: data.user_id,
          display_name: data.display_name,
        },
      };
    }
    memoryCsrfToken = null;
    if (res.status === 401) {
      return { status: "unauthenticated" };
    }
    return { status: "offline" };
  } catch {
    memoryCsrfToken = null;
    return { status: "offline" };
  }
}

/**
 * 로그인 (backend PR #10: POST /api/auth/login)
 */
export async function loginUser({ username, password }) {
  try {
    const res = await fetch("/api/auth/login", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ username, password }),
    });

    if (res.ok) {
      const data = await res.json();
      memoryCsrfToken = data.csrf_token || null;
      return {
        ok: true,
        user: {
          user_id: data.user_id,
          display_name: data.display_name,
        },
      };
    }

    if (res.status === 401) {
      return {
        ok: false,
        code: "UNAUTHENTICATED",
        message: "아이디 또는 비밀번호가 올바르지 않습니다.",
      };
    }

    if (res.status === 429) {
      const retryAfter = Number.parseInt(res.headers.get("Retry-After") || "60", 10);
      return {
        ok: false,
        code: "LOGIN_LIMITED",
        retryAfter: Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 60,
        message: "로그인 시도 횟수를 초과했습니다. 잠시 후 다시 시도해 주세요.",
      };
    }

    if (res.status === 403) {
      return {
        ok: false,
        code: "FORBIDDEN",
        message: "허용되지 않은 요청 출처입니다.",
      };
    }

    return {
      ok: false,
      code: "UNAVAILABLE",
      message: "인증 서버에 연결할 수 없습니다. 로컬 시연 모드로 체험할 수 있습니다.",
    };
  } catch {
    return {
      ok: false,
      code: "UNAVAILABLE",
      message: "인증 서버에 연결할 수 없습니다. 로컬 시연 모드로 체험할 수 있습니다.",
    };
  }
}

/**
 * 로그아웃 (backend PR #10: POST /api/auth/logout + X-CSRF-Token)
 */
export async function logoutUser() {
  try {
    if (memoryCsrfToken) {
      await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: {
          "X-CSRF-Token": memoryCsrfToken,
        },
      });
    }
  } catch {
    // 네트워크 오류가 나더라도 클라이언트 메모리 상태는 반드시 초기화
  } finally {
    memoryCsrfToken = null;
  }
}

/**
 * Backend 연결 상태 확인 (실제 /api/status 호출, 미연결 시 Mock 폴백)
 */
export async function fetchSystemStatus() {
  try {
    const res = await fetch("/api/status", {
      credentials: "same-origin",
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return { live: true, backend: true, db: Boolean(data.db), ai: Boolean(data.ai) };
  } catch {
    return { live: false, backend: false, db: false, ai: false };
  }
}

/* =====================================================================
 * M1 Live API Clients (B-03 Conversations & B-04 Criteria / First Search)
 * ===================================================================== */

export async function listConversations({ limit = 20, cursor = null } = {}) {
  const params = new URLSearchParams({ limit: String(limit) });
  if (cursor) params.set("cursor", String(cursor));
  return requestJson(`/api/conversations?${params.toString()}`);
}

export async function createConversation({ title = "새 대화", idempotencyKey } = {}) {
  const trimmed = String(title || "").trim() || "새 대화";
  return requestJson("/api/conversations", {
    method: "POST",
    idempotencyKey,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title: trimmed.slice(0, 200) }),
  });
}

export async function getConversation(conversationId) {
  return requestJson(`/api/conversations/${encodeURIComponent(conversationId)}`);
}

export async function listMessages(conversationId, { limit = 50, cursor = null } = {}) {
  const params = new URLSearchParams({ limit: String(limit) });
  if (cursor) params.set("cursor", String(cursor));
  return requestJson(
    `/api/conversations/${encodeURIComponent(conversationId)}/messages?${params.toString()}`
  );
}

export async function sendMessage(
  conversationId,
  { content, asOf = null, idempotencyKey }
) {
  const body = { content };
  if (asOf && String(asOf).trim()) {
    body.as_of = String(asOf).trim();
  }
  return requestJson(
    `/api/conversations/${encodeURIComponent(conversationId)}/messages`,
    {
      method: "POST",
      idempotencyKey,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }
  );
}

export async function getCriteria(conversationId) {
  return requestJson(
    `/api/conversations/${encodeURIComponent(conversationId)}/criteria`
  );
}

export async function editCriteria(conversationId, { payload, idempotencyKey }) {
  return requestJson(
    `/api/conversations/${encodeURIComponent(conversationId)}/criteria`,
    {
      method: "PATCH",
      idempotencyKey,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  );
}

export async function confirmCriteria(
  conversationId,
  { draftId, revision, scope = null, idempotencyKey }
) {
  const body = { draft_id: draftId, revision };
  if (scope) {
    body.scope = scope;
  }
  return requestJson(
    `/api/conversations/${encodeURIComponent(conversationId)}/criteria/confirm`,
    {
      method: "POST",
      idempotencyKey,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }
  );
}

export async function cancelCriteria(
  conversationId,
  { draftId, revision, idempotencyKey }
) {
  return requestJson(
    `/api/conversations/${encodeURIComponent(conversationId)}/criteria/cancel`,
    {
      method: "POST",
      idempotencyKey,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ draft_id: draftId, revision }),
    }
  );
}

export async function runSearch(
  conversationId,
  { criteriaVersion, scope = { type: "initial" }, limit = 20, idempotencyKey }
) {
  return requestJson(
    `/api/conversations/${encodeURIComponent(conversationId)}/search`,
    {
      method: "POST",
      idempotencyKey,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        criteria_version: criteriaVersion,
        scope,
        limit,
      }),
    }
  );
}

export async function runFirstSearch(
  conversationId,
  { criteriaVersion, limit = 20, idempotencyKey }
) {
  return runSearch(conversationId, {
    criteriaVersion,
    scope: { type: "initial" },
    limit,
    idempotencyKey,
  });
}

export async function listSearchResults(
  conversationId,
  { limit = 20, cursor = null } = {}
) {
  const params = new URLSearchParams({ limit: String(limit) });
  if (cursor) params.set("cursor", String(cursor));
  return requestJson(
    `/api/conversations/${encodeURIComponent(conversationId)}/results?${params.toString()}`
  );
}

export async function selectSearchResult(
  conversationId,
  { selectionRevision, target, idempotencyKey }
) {
  return requestJson(
    `/api/conversations/${encodeURIComponent(conversationId)}/result-selection`,
    {
      method: "POST",
      idempotencyKey,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        selection_revision: selectionRevision,
        target,
      }),
    }
  );
}

export const realM2Client = {
  mode: "real",
  listSearchResults,
  confirmCriteria,
  runSearch,
  getSearchResult,
  selectSearchResult,
};

export async function getSearchResult(
  conversationId,
  resultId,
  { limit = 20, cursor = null } = {}
) {
  const params = new URLSearchParams({ limit: String(limit) });
  if (cursor) params.set("cursor", String(cursor));
  return requestJson(
    `/api/conversations/${encodeURIComponent(conversationId)}/results/${encodeURIComponent(resultId)}?${params.toString()}`
  );
}

/* =====================================================================
 * Offline Demo Mode Helpers (used ONLY when currentUser.isDemo === true)
 * ===================================================================== */

const DEPT_ALIASES = [
  { canonical: "컴퓨터공학과", keywords: ["컴공과", "컴공", "컴퓨터공학", "컴퓨터과", "cs"] },
  { canonical: "전자전기공학과", keywords: ["전자과", "전자공학", "전자전기", "전기전자", "전전", "ee"] },
  { canonical: "인공지능대학원", keywords: ["인공지능대학원", "ai대학원", "인공지능과", "ai학부", "ai학과"] },
  { canonical: "데이터사이언스학과", keywords: ["데이터사이언스", "데사과", "데사", "데이터학과"] },
  { canonical: "소프트웨어학과", keywords: ["소프트웨어학과", "소프트웨어과", "소웨과", "소웨", "sw학과"] },
];

const UNIV_ALIASES = [
  { canonical: "KAIST", keywords: ["kaist", "카이스트", "한국과학기술원"] },
  { canonical: "POSTECH", keywords: ["postech", "포스텍", "포항공대", "포항공과대학교"] },
  { canonical: "서울대학교", keywords: ["서울대", "서울대학교", "snu"] },
  { canonical: "연세대학교", keywords: ["연세대", "연세대학교", "연대"] },
  { canonical: "성균관대학교", keywords: ["성균관대", "성균관대학교", "성대"] },
  { canonical: "고려대학교", keywords: ["고려대", "고려대학교", "고대"] },
  { canonical: "한양대학교", keywords: ["한양대", "한양대학교"] },
  { canonical: "경북대학교", keywords: ["경북대", "경북대학교"] },
  { canonical: "부산대학교", keywords: ["부산대", "부산대학교"] },
  { canonical: "UNIST", keywords: ["unist", "유니스트", "울산과학기술원"] },
];

const AREA_ALIASES = [
  { targets: ["자연어처리", "LLM", "LLM 평가"], keywords: ["자연어", "nlp", "llm", "언어모델"] },
  { targets: ["컴퓨터비전", "온디바이스 AI", "경량화"], keywords: ["비전", "vision", "온디바이스", "경량화"] },
  { targets: ["데이터베이스", "벡터 검색", "분산시스템"], keywords: ["데이터베이스", "db", "벡터", "분산"] },
  { targets: ["정보검색"], keywords: ["정보검색", "ir"] },
  { targets: ["멀티모달", "문서 이해"], keywords: ["멀티모달", "문서"] },
  { targets: ["AI 안전성"], keywords: ["안전성", "safety", "평가"] },
];

function matchesNaturalCriterion(prof, rawLabel) {
  const text = rawLabel.toLowerCase();

  let matchedAnyDimension = false;
  if (text.includes("박사")) {
    matchedAnyDimension = true;
  }

  const matchedDepts = DEPT_ALIASES.filter((d) =>
    d.keywords.some((k) => text.includes(k))
  ).map((d) => d.canonical);
  if (matchedDepts.length > 0) {
    matchedAnyDimension = true;
    if (!matchedDepts.includes(prof.department)) return false;
  }

  const matchedUnivs = UNIV_ALIASES.filter((u) =>
    u.keywords.some((k) => text.includes(k))
  ).map((u) => u.canonical);
  if (matchedUnivs.length > 0) {
    matchedAnyDimension = true;
    if (!matchedUnivs.some((u) => prof.affiliation.includes(u))) return false;
  }

  const ranks = new Set();
  if (/조교수\s*이상/.test(text)) {
    ranks.add("조교수");
    ranks.add("부교수");
    ranks.add("정교수");
  } else if (/부교수\s*이상/.test(text)) {
    ranks.add("부교수");
    ranks.add("정교수");
  } else {
    if (text.includes("부교수")) ranks.add("부교수");
    if (text.includes("조교수")) ranks.add("조교수");
    if (text.includes("정교수")) ranks.add("정교수");
  }
  if (ranks.size > 0) {
    matchedAnyDimension = true;
    if (!ranks.has(prof.rank)) return false;
  }

  const firstAuthorMatch = text.match(/주저자\s*(\d+)\s*편/);
  if (firstAuthorMatch) {
    matchedAnyDimension = true;
    const minCount = Number(firstAuthorMatch[1]);
    if (prof.firstAuthorCount < minCount) return false;
  } else {
    const paperMatch = text.match(/(\d+)\s*편/);
    if (paperMatch) {
      matchedAnyDimension = true;
      const minCount = Number(paperMatch[1]);
      if (text.includes("이하")) {
        if (prof.recent3yScieCount > minCount) return false;
      } else if (prof.recent3yScieCount < minCount) {
        return false;
      }
    }
  }

  const yearMatch = text.match(/(20\d{2})\s*년/);
  if (yearMatch) {
    matchedAnyDimension = true;
    const yr = Number(yearMatch[1]);
    if (text.includes("이전")) {
      if (prof.phdYear > yr) return false;
    } else if (prof.phdYear < yr) {
      return false;
    }
  }

  const matchedAreas = AREA_ALIASES.filter((a) =>
    a.keywords.some((k) => text.includes(k))
  ).flatMap((a) => a.targets);
  if (matchedAreas.length > 0) {
    matchedAnyDimension = true;
    if (!prof.researchAreas.some((area) => matchedAreas.includes(area))) {
      return false;
    }
  }

  if (!matchedAnyDimension) {
    const tokens = rawLabel
      .split(/[,/|]|\s+또는\s+|\s+및\s+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 2);
    if (tokens.length === 0) return true;
    const haystack = [
      prof.name,
      prof.department,
      prof.affiliation,
      prof.rank,
      ...prof.researchAreas,
    ]
      .join(" ")
      .toLowerCase();
    return tokens.some((tok) => haystack.includes(tok.toLowerCase()));
  }

  return true;
}

export function runMockCriteriaSearch({ criteria, basePoolIds = null }) {
  const activeMandatory = criteria.mandatory.filter((c) => c.enabled);
  const activePreferred = criteria.preferred.filter((c) => c.enabled);

  let pool = basePoolIds
    ? MOCK_PROFESSORS.filter((p) => basePoolIds.includes(p.id))
    : [...MOCK_PROFESSORS];

  for (const cond of activeMandatory) {
    pool = pool.filter((prof) => matchesNaturalCriterion(prof, cond.label));
  }

  if (activePreferred.length > 0) {
    pool.sort((a, b) => {
      const aScore = activePreferred.reduce(
        (acc, cond) => acc + (matchesNaturalCriterion(a, cond.label) ? 1 : 0),
        0
      );
      const bScore = activePreferred.reduce(
        (acc, cond) => acc + (matchesNaturalCriterion(b, cond.label) ? 1 : 0),
        0
      );
      if (bScore !== aScore) return bScore - aScore;
      return b.recent3yScieCount - a.recent3yScieCount;
    });
  }

  return {
    totalCount: pool.length,
    candidateIds: pool.map((p) => p.id),
    rows: pool,
    unverifiedItems: criteria.unverified.map((u) => u.label),
  };
}

export function simulateDocumentUpload(fileName) {
  const doc = {
    ...SAMPLE_UPLOADED_DOC,
    id: `DOC-${Date.now()}`,
    fileName: fileName || SAMPLE_UPLOADED_DOC.fileName,
  };
  const criteria = createDefaultCriteria("document");
  criteria.docId = doc.id;
  criteria.docName = doc.fileName;
  return { doc, criteria };
}

export function simulateChatReply({ text, activePool, activeResult, uploadedDoc }) {
  const q = text.trim();

  if (q.includes("필수 조건") || q.includes("조건 변경") || q.includes("조건 수정")) {
    const nextCriteria = activePool?.criteria
      ? {
          ...activePool.criteria,
          id: `crit-${Date.now()}`,
          confirmed: false,
          mandatory: (activePool.criteria.mandatory || []).map((m) => ({ ...m })),
          preferred: (activePool.criteria.preferred || []).map((p) => ({ ...p })),
          unverified: (activePool.criteria.unverified || []).map((u) => ({ ...u })),
        }
      : createDefaultCriteria("chat");
    return {
      intent: "change_criteria",
      source: "ai",
      text: "현재 확정된 조건을 불러와 수정 초안을 구성했습니다. 필수 조건을 수정해 확정하면 새 기본 후보군을 생성합니다.",
      criteriaDraft: nextCriteria,
      tokenCost: 1150,
    };
  }

  if (
    uploadedDoc &&
    (q.includes("문서") || q.includes("공고") || q.includes("원문") || q.includes("영어"))
  ) {
    return {
      intent: "document",
      source: "doc",
      text: `[${uploadedDoc.fileName}] p.2 강의 요건에 "전공 과목 영어 강의(EMI) 진행이 가능한 지원자"가 명시되어 있습니다.\n영어 강의 가능 여부는 DB에 없는 항목이라 '확인 불가'로 분류되어 있으며, [공고 원문 비교]에서 해당 문단을 확인할 수 있습니다.`,
      tokenCost: 920,
    };
  }

  const mentionedProf = MOCK_PROFESSORS.find((p) => q.includes(p.name));
  if (
    mentionedProf &&
    (q.includes("상세") || q.includes("논문") || q.includes("누구") || q.includes("자세히"))
  ) {
    const matches = MOCK_PROFESSORS.filter((p) => p.name === mentionedProf.name);
    if (matches.length > 1) {
      return {
        intent: "detail",
        source: "db",
        text: `DB에 동명이인 '${mentionedProf.name}' 교수가 ${matches.length}명 확인됩니다 (${matches
          .slice(0, 4)
          .map((m) => `${m.id} · ${m.affiliation} ${m.department}`)
          .join(", ")}). 각 행의 [근거 논문 보기]에서 상세 실적을 확인하세요.`,
        resultPayload: {
          isDetailView: true,
          label: `${mentionedProf.name} 동명이인 조회`,
          rows: matches,
          candidateIds: matches.map((m) => m.id),
          unverifiedItems: [],
        },
        tokenCost: 1280,
      };
    }
    return {
      intent: "detail",
      source: "db",
      text: `${mentionedProf.name} 교수(${mentionedProf.id}, ${mentionedProf.affiliation} ${mentionedProf.department})의 DB 확인 결과입니다. 최근 3년 SCIE ${mentionedProf.recent3yScieCount}편, 주요 연구 분야는 ${mentionedProf.researchAreas.join(", ")}입니다.`,
      resultPayload: {
        isDetailView: true,
        label: `${mentionedProf.name} 상세`,
        rows: [mentionedProf],
        candidateIds: [mentionedProf.id],
        unverifiedItems: [],
      },
      tokenCost: 1050,
    };
  }

  const hasFilterHint =
    DEPT_ALIASES.some((d) => d.keywords.some((k) => q.toLowerCase().includes(k))) ||
    UNIV_ALIASES.some((u) => u.keywords.some((k) => q.toLowerCase().includes(k))) ||
    AREA_ALIASES.some((a) => a.keywords.some((k) => q.toLowerCase().includes(k))) ||
    /\d+\s*편|부교수|조교수|정교수|좁히|만\s*보여|찾아|검색/.test(q);

  if (activePool && hasFilterHint) {
    const scopeIds = activeResult ? activeResult.candidateIds : activePool.candidateIds;
    const scopeName = activeResult ? activeResult.id : `1차 기본 후보 v${activePool.version}`;
    const scopedPool = MOCK_PROFESSORS.filter((p) => scopeIds.includes(p.id));
    const filtered = scopedPool.filter((prof) => matchesNaturalCriterion(prof, q));
    const filterLabel = q.length > 18 ? `${q.slice(0, 18)}…` : q;

    return {
      intent: "search",
      source: "db",
      text:
        filtered.length > 0
          ? `[${scopeName}] 범위 안에서 '${q}' 조건으로 조회한 결과 ${filtered.length}명이 확인되었습니다. 기본 후보군 밖의 인물은 포함되지 않습니다.`
          : `[${scopeName}] 범위 안에서 '${q}' 조건을 만족하는 후보가 0건입니다. 조건을 완화하거나 1차 기본 후보로 돌아가 다시 조회할 수 있습니다.`,
      resultPayload: {
        isFollowUp: true,
        label: filterLabel,
        scopeName,
        rows: filtered,
        candidateIds: filtered.map((p) => p.id),
        unverifiedItems: activePool.unverifiedItems || [],
      },
      tokenCost: 1420,
    };
  }

  if (hasFilterHint || q.includes("채용") || q.includes("교수") || q.includes("조건")) {
    const draft = createDefaultCriteria("chat");
    const lowerQ = q.toLowerCase();
    const hasCustomConstraint =
      DEPT_ALIASES.some((d) => d.keywords.some((k) => lowerQ.includes(k))) ||
      UNIV_ALIASES.some((u) => u.keywords.some((k) => lowerQ.includes(k))) ||
      AREA_ALIASES.some((a) => a.keywords.some((k) => lowerQ.includes(k))) ||
      /\d+\s*편|부교수|조교수|정교수/.test(q);
    if (hasCustomConstraint) {
      const cleanedLabel =
        q.replace(/\s*채용\s*조건으로\s*검색해줘\s*$/, "").trim() || q;
      draft.mandatory = [
        { id: `m-custom-${Date.now()}`, label: cleanedLabel, enabled: true, field: "custom" },
      ];
      draft.preferred = [];
      if (!lowerQ.includes("영어") && !lowerQ.includes("emi")) {
        draft.unverified = [];
      }
    }
    return {
      intent: "search",
      source: "ai",
      text: "입력하신 내용에서 검색 조건을 추출했습니다. 2단계 조건 카드에서 확인·수정한 뒤 확정해 주세요.",
      criteriaDraft: draft,
      tokenCost: 1200,
    };
  }

  return {
    intent: "general",
    source: "ai",
    text: "교수 채용에서는 필수 자격(학위·최소 논문 수·학과 등)으로 1차 기본 후보를 고정한 뒤, 연구 분야 적합도와 주저자 실적 같은 우대 조건으로 후속 검토를 진행하는 것이 일반적입니다.\n특정 교수의 실적이나 논문 정보는 DB 공식 데이터 검색을 통해 확인해 주세요.",
    tokenCost: 780,
  };
}
