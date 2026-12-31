/**
 * Frontend M1 structured criteria & search result helpers aligned with
 * backend PR #10 (app/first_search/contracts.py).
 *
 * Strictly stays inside A's UI presentation boundary:
 * - Never constructs SQL or references source DB tables/columns.
 * - Treats application_id as an opaque string and never re-judges rows client-side.
 */

export const LIVE_M1_QUICK_PROMPTS = [
  "최근 2년 내 SCIE 등재 학술지에 1저자로 논문을 게재한 지원자",
  "최근 2년 내 SCIE 등재 학술지에 1저자로 논문을 2편 이상 게재한 지원자",
  "로봇 분야에서 최근 3년 내 SCIE 등재 학술지에 1저자로 논문을 게재한 지원자",
  "데이터베이스 분야에서 최근 2년 내 SCIE 등재 학술지에 1저자로 논문을 게재한 지원자",
  "컴퓨터공학 박사이면서 최근 2년 내 SCIE 등재 학술지에 1저자로 논문을 게재한 지원자",
  "컴퓨터공학 박사학위 소지자",
  "산업체 경력이 5년 이상인 지원자",
];

export function isFirstAuthorCount(field) {
  return field === "scie_first_author_count" || field === "top_first_author_count";
}

export const RULE_FIELD_OPTIONS = [
  { value: "research_field", label: "연구 분야" },
  { value: "scie_first_author_count", label: "SCIE 등재 학술지 1저자 논문 수" },
  { value: "top_first_author_count", label: "유명학회 1저자 논문 수" },
  { value: "degree", label: "학위" },
  { value: "career", label: "경력" },
  { value: "sci_paper_count", label: "SCI 논문 수" },
];

// 카드에서 값을 고치지 않고 그대로 보여 주는 조건. 편집 중에도 백엔드가 준 값을 바꾸지 않는다.
export function isReadOnlyRule(field) {
  return field === "paper_count" || field === "field_group";
}

function formatPaperCount({ value, years }) {
  const { min_count: count, authors = [], indexes = [], accepted = [] } = value || {};
  return [
    years ? `최근 ${years}년 내` : "",
    indexes.join("·"),
    authors.join("·"),
    `논문 ${count}편 이상`,
    accepted.length
      ? `(${accepted.map((a) => `${a.fields.join("·")} 분야는 ${a.index}도 ${a.counts_as}로 인정`).join(", ")})`
      : "",
  ].filter(Boolean).join(" ");
}

const EVIDENCE_TYPE_LABELS = {
  paper: "논문",
  profile: "프로필",
  degree: "학위",
  career: "경력",
};

export function formatEvidenceTypeLabel(type) {
  return EVIDENCE_TYPE_LABELS[type] || String(type ?? "근거");
}

export function formatRuleLabel(rule) {
  if (!rule) return "";
  if (rule.field === "research_field") {
    return `연구 분야: ${rule.value}`;
  }
  if (isFirstAuthorCount(rule.field)) {
    const target = rule.field === "scie_first_author_count" ? "SCIE 등재 학술지" : "유명학회";
    return `최근 ${rule.years}년 내 ${target} 1저자 논문 ${rule.value}편 이상`;
  }
  if (rule.field === "degree") {
    const major = String(rule.value?.major ?? "").trim();
    const level = String(rule.value?.level ?? "").trim();
    const levelLabel = level && !level.endsWith("학위") ? `${level}학위` : level;
    return [major, levelLabel].filter(Boolean).join(" ") || "학위 조건";
  }
  if (rule.field === "career") {
    const workplace = String(rule.value?.workplace ?? "").trim();
    const minYears = rule.value?.min_years ?? 1;
    const ongoing = rule.value?.ongoing ? " (재직 중 포함)" : "";
    return `${workplace} 경력 ${minYears}년 이상${ongoing}`.trim();
  }
  if (rule.field === "paper_count") return formatPaperCount(rule);
  if (rule.field === "field_group") return `${rule.value?.group}계열`;
  if (rule.field === "sci_paper_count") {
    return `SCI 논문 ${rule.value}편 이상`;
  }
  return `${rule.field} ${rule.operator} ${rule.value}`;
}

export function formatGroupLabel(group) {
  if (!group || !Array.isArray(group.items)) return "";
  const joiner = group.op === "or" ? " 또는 " : " 및 ";
  return group.items
    .map((item) => {
      if (item && Array.isArray(item.items)) {
        const inner = formatGroupLabel(item);
        return group.items.length > 1 ? `(${inner})` : inner;
      }
      return formatRuleLabel(item);
    })
    .join(joiner);
}

export function collectGroupRules(group, out = []) {
  if (!group || !Array.isArray(group.items)) return out;
  for (const item of group.items) {
    if (item && Array.isArray(item.items)) {
      collectGroupRules(item, out);
    } else if (item && item.id) {
      out.push(item);
    }
  }
  return out;
}

export function collectRuleMap(criteria) {
  const map = new Map();
  if (!criteria) return map;
  for (const r of collectGroupRules(criteria.required)) {
    map.set(r.id, r);
  }
  for (const r of criteria.preferred || []) {
    if (r && r.id) map.set(r.id, r);
  }
  return map;
}

export function cloneCriteriaDraft(draft) {
  return JSON.parse(JSON.stringify(draft));
}

export function createStructuredRule({
  field,
  value,
  years = 2,
  level = "",
  major = "",
  workplace = "",
  minYears = 5,
  existingIds = [],
}) {
  const taken = new Set(existingIds);
  let seq = taken.size + 1;
  let id = `k${seq}`;
  while (taken.has(id)) {
    seq += 1;
    id = `k${seq}`;
  }

  if (field === "research_field") {
    const trimmed = String(value ?? "").trim();
    if (!trimmed || trimmed.length > 100 || trimmed.includes("\0")) {
      throw new Error("연구 분야를 1~100자 이내로 입력해 주세요.");
    }
    return {
      id,
      field: "research_field",
      operator: "eq",
      value: trimmed,
      years: null,
    };
  }

  if (field === "degree") {
    const cleanMajor = String(major ?? "").trim();
    const cleanLevel = String(level ?? "").trim();
    if (!cleanMajor || cleanMajor.length > 100 || cleanMajor.includes("\0")) {
      throw new Error("전공을 1~100자 이내로 입력해 주세요.");
    }
    if (!cleanLevel || cleanLevel.length > 100 || cleanLevel.includes("\0")) {
      throw new Error("학위 구분(예: 박사, 석사)을 1~100자 이내로 입력해 주세요.");
    }
    return {
      id,
      field: "degree",
      operator: "eq",
      value: { level: cleanLevel, major: cleanMajor },
      years: null,
    };
  }

  if (field === "career") {
    const cleanWorkplace = String(workplace ?? "").trim();
    const parsedMinYears = Number.parseInt(String(minYears ?? ""), 10);
    if (!cleanWorkplace || cleanWorkplace.length > 100 || cleanWorkplace.includes("\0")) {
      throw new Error("근무처/경력 구분(예: 산업체)을 1~100자 이내로 입력해 주세요.");
    }
    if (!Number.isInteger(parsedMinYears) || parsedMinYears < 1 || parsedMinYears > 100) {
      throw new Error("최소 경력 연수는 1~100 사이 정수로 입력해 주세요.");
    }
    return {
      id,
      field: "career",
      operator: "gte",
      value: { workplace: cleanWorkplace, min_years: parsedMinYears },
      years: null,
    };
  }

  const parsedCount = Number.parseInt(String(value ?? ""), 10);
  if (!Number.isInteger(parsedCount) || parsedCount < 0 || parsedCount > 100000) {
    throw new Error("논문 편수는 0 이상의 정수로 입력해 주세요.");
  }

  if (isFirstAuthorCount(field)) {
    const parsedYears = Number.parseInt(String(years ?? ""), 10);
    if (!Number.isInteger(parsedYears) || parsedYears < 1 || parsedYears > 100) {
      throw new Error("기간(년)은 1~100 사이 정수로 입력해 주세요.");
    }
    return {
      id,
      field,
      operator: "gte",
      value: parsedCount,
      years: parsedYears,
    };
  }

  return {
    id,
    field: "sci_paper_count",
    operator: "gte",
    value: parsedCount,
    years: null,
  };
}

export function updateRuleInGroup(group, ruleId, patch) {
  if (!group || !Array.isArray(group.items)) return group;
  return {
    ...group,
    items: group.items.map((item) => {
      if (item && Array.isArray(item.items)) {
        return updateRuleInGroup(item, ruleId, patch);
      }
      if (item && item.id === ruleId) {
        return { ...item, ...patch };
      }
      return item;
    }),
  };
}

export function removeRuleFromGroup(group, ruleId) {
  if (!group || !Array.isArray(group.items)) return group;
  const nextItems = [];
  for (const item of group.items) {
    if (item && Array.isArray(item.items)) {
      const cleaned = removeRuleFromGroup(item, ruleId);
      if (cleaned.items.length > 0) {
        nextItems.push(cleaned);
      }
    } else if (item && item.id !== ruleId) {
      nextItems.push(item);
    }
  }
  return {
    ...group,
    items: nextItems,
  };
}

const DATE_RE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;

function sanitizeRule(rule) {
  if (!rule || isReadOnlyRule(rule.field)) return rule;
  if (rule.field === "research_field") {
    return {
      ...rule,
      operator: "eq",
      value: String(rule.value ?? "").trim(),
      years: null,
    };
  }
  if (rule.field === "degree") {
    return {
      ...rule,
      operator: "eq",
      value: {
        level: String(rule.value?.level ?? "").trim(),
        major: String(rule.value?.major ?? "").trim(),
      },
      years: null,
    };
  }
  if (rule.field === "career") {
    return {
      ...rule,
      operator: "gte",
      value: {
        ...rule.value,
        workplace: String(rule.value?.workplace ?? "").trim(),
        min_years: Number.parseInt(String(rule.value?.min_years ?? 1), 10),
      },
      years: null,
    };
  }
  if (isFirstAuthorCount(rule.field)) {
    return {
      ...rule,
      operator: "gte",
      value: Number.parseInt(String(rule.value ?? 0), 10),
      years: Number.parseInt(String(rule.years ?? 1), 10),
    };
  }
  return {
    ...rule,
    operator: "gte",
    value: Number.parseInt(String(rule.value ?? 0), 10),
    years: null,
  };
}

function sanitizeGroup(group) {
  if (!group || !Array.isArray(group.items)) return group;
  return {
    ...group,
    items: group.items.map((item) =>
      item && Array.isArray(item.items) ? sanitizeGroup(item) : sanitizeRule(item)
    ),
  };
}

export function sanitizeCriteriaDraft(draft) {
  if (!draft) return draft;
  return {
    ...draft,
    as_of: String(draft.as_of ?? "").trim(),
    required: sanitizeGroup(draft.required),
    preferred: (draft.preferred || []).map(sanitizeRule),
  };
}

export function validateCriteriaDraft(draft) {
  const sanitized = sanitizeCriteriaDraft(draft);
  if (!sanitized || !DATE_RE.test(sanitized.as_of)) {
    return {
      ok: false,
      error: "기준일은 YYYY-MM-DD 형식으로 입력해 주세요.",
      sanitized,
    };
  }
  const reqRules = collectGroupRules(sanitized.required);
  const prefRules = sanitized.preferred || [];
  if (reqRules.length === 0) {
    return {
      ok: false,
      error: "필수 조건은 최소 1개 이상 필요합니다.",
      sanitized,
    };
  }
  if (prefRules.length > 20) {
    return {
      ok: false,
      error: "우대 조건은 최대 20개까지 등록할 수 있습니다.",
      sanitized,
    };
  }
  if (reqRules.length + prefRules.length > 40) {
    return {
      ok: false,
      error: "전체 조건은 최대 40개까지 등록할 수 있습니다.",
      sanitized,
    };
  }
  for (const r of [...reqRules, ...prefRules]) {
    if (isReadOnlyRule(r.field)) continue;
    if (r.field === "research_field") {
      if (!r.value || r.value.length > 100 || r.value.includes("\0")) {
        return {
          ok: false,
          error: "연구 분야 입력란이 비어 있거나 100자를 초과했습니다.",
          sanitized,
        };
      }
    } else if (r.field === "degree") {
      const major = r.value?.major ?? "";
      const level = r.value?.level ?? "";
      if (
        !major ||
        major.length > 100 ||
        major.includes("\0") ||
        !level ||
        level.length > 100 ||
        level.includes("\0")
      ) {
        return {
          ok: false,
          error: "학위 조건의 전공과 학위 구분은 각각 1~100자 이내로 입력해 주세요.",
          sanitized,
        };
      }
    } else if (r.field === "career") {
      const workplace = r.value?.workplace ?? "";
      const minYears = r.value?.min_years;
      if (!workplace || workplace.length > 100 || workplace.includes("\0")) {
        return {
          ok: false,
          error: "경력 조건의 근무처 구분은 1~100자 이내로 입력해 주세요.",
          sanitized,
        };
      }
      if (!Number.isInteger(minYears) || minYears < 1 || minYears > 100) {
        return {
          ok: false,
          error: "경력 연수는 1~100 사이의 정수로 입력해 주세요.",
          sanitized,
        };
      }
    } else if (!Number.isInteger(r.value) || r.value < 0 || r.value > 100000) {
      return {
        ok: false,
        error: "논문 편수는 0 이상 100,000 이하의 정수로 입력해 주세요.",
        sanitized,
      };
    } else if (
      isFirstAuthorCount(r.field) &&
      (!Number.isInteger(r.years) || r.years < 1 || r.years > 100)
    ) {
      return {
        ok: false,
        error: "기간(년)은 1~100 사이의 정수로 입력해 주세요.",
        sanitized,
      };
    }
  }
  return { ok: true, error: "", sanitized };
}

/**
 * Build a strict Edit payload matching backend `app/first_search/contracts.py` (`extra="forbid"`).
 * Only includes changed non-null fields (`as_of`, `required`, `preferred`).
 * Returns null if no fields changed.
 */
export function buildEditPayload(originalDraft, editedDraft) {
  if (!originalDraft || !editedDraft) return null;
  const cleanOrig = sanitizeCriteriaDraft(originalDraft);
  const cleanEdit = sanitizeCriteriaDraft(editedDraft);
  const payload = {
    draft_id: originalDraft.draft_id,
    revision: originalDraft.revision,
  };
  let changed = false;

  if (cleanEdit.as_of && cleanEdit.as_of !== cleanOrig.as_of) {
    payload.as_of = cleanEdit.as_of;
    changed = true;
  }
  if (
    cleanEdit.required &&
    JSON.stringify(cleanEdit.required) !== JSON.stringify(cleanOrig.required)
  ) {
    payload.required = cleanEdit.required;
    changed = true;
  }
  if (
    Array.isArray(cleanEdit.preferred) &&
    JSON.stringify(cleanEdit.preferred) !== JSON.stringify(cleanOrig.preferred || [])
  ) {
    payload.preferred = cleanEdit.preferred;
    changed = true;
  }

  return changed ? payload : null;
}

const SOURCE_BADGE_MAP = {
  database: { key: "db", label: "DB 공식 데이터", cls: "db", isOfficial: true },
  db: { key: "db", label: "DB 공식 데이터", cls: "db", isOfficial: true },
  mock: { key: "mock", label: "모의 데이터", cls: "mock", isOfficial: false },
  doc: { key: "doc", label: "업로드 공고문", cls: "doc", isOfficial: false },
  document: { key: "doc", label: "업로드 공고문", cls: "doc", isOfficial: false },
  uploaded_document: { key: "doc", label: "업로드 공고문", cls: "doc", isOfficial: false },
  ai: { key: "ai", label: "AI 일반 안내 (참고용)", cls: "ai", isOfficial: false },
  general: { key: "ai", label: "AI 일반 안내 (참고용)", cls: "ai", isOfficial: false },
  assistant: { key: "ai", label: "AI 일반 안내 (참고용)", cls: "ai", isOfficial: false },
};

const UNKNOWN_SOURCE_BADGE = {
  key: "unknown",
  label: "출처 미확인 (참고용)",
  cls: "unknown",
  isOfficial: false,
};

/**
 * Resolve display badge for backend/demo source & intent values.
 * Never classifies missing, mock, or unrecognized sources as official DB data.
 */
export function resolveSourceBadge(source, intent = null) {
  const normalizedSource =
    typeof source === "string" ? source.trim().toLowerCase() : "";
  if (normalizedSource && SOURCE_BADGE_MAP[normalizedSource]) {
    return SOURCE_BADGE_MAP[normalizedSource];
  }

  const normalizedIntent =
    typeof intent === "string" ? intent.trim().toLowerCase() : "";
  if (!normalizedSource) {
    if (normalizedIntent === "document") return SOURCE_BADGE_MAP.document;
    if (normalizedIntent === "general") return SOURCE_BADGE_MAP.general;
  }

  return UNKNOWN_SOURCE_BADGE;
}

/**
 * Convert backend Result (`POST /search` or `GET /results/{rid}`) into the unified
 * CandidateWorkspace shape without re-evaluating eligibility or fabricating fields.
 */
export function normalizeLiveResult(apiResult, criteria = null) {
  const rows = (apiResult.items || []).map((row) => ({
    application_id: String(row.application_id),
    research_field: row.research_field ?? null,
    evidence: Array.isArray(row.evidence) ? row.evidence : [],
    matched_preferred: Array.isArray(row.matched_preferred) ? row.matched_preferred : [],
  }));
  const resultId = apiResult.result_id != null ? String(apiResult.result_id) : "";
  const candidateVersion = apiResult.candidate_version ?? null;
  const label =
    apiResult.label || (candidateVersion != null ? `R${candidateVersion}` : "R1");
  const unverifiable = Array.isArray(apiResult.unverifiable) ? apiResult.unverifiable : [];

  return {
    isLive: true,
    id: label,
    resultId,
    label,
    source: apiResult.source ?? null,
    intent: apiResult.intent ?? null,
    criteriaVersion: apiResult.criteria_version ?? null,
    candidateVersion,
    baseResultId: apiResult.base_result_id != null ? String(apiResult.base_result_id) : null,
    scope: apiResult.scope ?? null,
    totalCount: Number(apiResult.total ?? rows.length),
    rows,
    unverifiable,
    unverifiableTotal: Number(apiResult.unverifiable_total ?? unverifiable.length),
    nextCursor: apiResult.next_cursor ?? null,
    criteria: apiResult.criteria ?? criteria,
  };
}

export function groupUnverifiable(issues = []) {
  const applications = new Map();
  const general = [];
  for (const issue of issues) {
    const id = issue.application_id;
    if (id == null) {
      general.push(issue);
      continue;
    }
    if (!applications.has(id)) applications.set(id, []);
    applications.get(id).push(issue);
  }
  return { applications: [...applications], general };
}

export function canConfirmGroup(group, unavailableIds) {
  const available = (item) => Array.isArray(item.items)
    ? canConfirmGroup(item, unavailableIds)
    : !unavailableIds.has(item.id);
  return group.op === "or" ? group.items.some(available) : group.items.every(available);
}
