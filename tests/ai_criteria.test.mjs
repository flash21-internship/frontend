import assert from "node:assert/strict";
import test from "node:test";
import { buildEditPayload, formatRuleLabel, validateCriteriaDraft } from "../src/utils/criteriaModel.js";

const papers = {
  id: "k1", field: "paper_count", operator: "gte", years: 3, decisions: {},
  value: { min_count: 3, authors: ["1저자", "교신저자"], indexes: ["KCI"], accepted: [] },
};
const group = { id: "k2", field: "field_group", operator: "eq", years: null, value: { group: "이공", answers: {} } };
const career = {
  id: "k3", field: "career", operator: "gte", years: null,
  value: { workplace: "대학", min_years: 3, ongoing: true },
};

test("AI가 만든 조건을 읽을 수 있게 표시한다", () => {
  assert.equal(formatRuleLabel(papers), "최근 3년 내 KCI 1저자·교신저자 논문 3편 이상");
  assert.equal(formatRuleLabel(group), "이공계열");
  assert.equal(formatRuleLabel(career), "대학 경력 3년 이상 (재직 중 포함)");
});

test("다른 값을 고쳐도 AI가 만든 조건이 바뀌지 않는다", () => {
  const draft = {
    draft_id: "d", revision: 1, as_of: "2026-12-31", preferred: [],
    required: { op: "and", items: [papers, group, career] },
  };
  assert.equal(validateCriteriaDraft(draft).ok, true);
  assert.equal(buildEditPayload(draft, structuredClone(draft)), null);
  const edited = structuredClone(draft);
  edited.required.items[2].value.min_years = 4;
  const { items } = buildEditPayload(draft, edited).required;
  assert.deepEqual(items.slice(0, 2), [papers, group]);
  assert.deepEqual(items[2].value, { workplace: "대학", min_years: 4, ongoing: true });
});
