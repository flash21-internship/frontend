import assert from "node:assert/strict";
import test from "node:test";
import { canConfirmGroup, groupUnverifiable } from "../src/utils/criteriaModel.js";

test("지원서 하나에 여러 사유를 모으고 공통 안내는 따로 둔다", () => {
  const first = { application_id: "005", criterion_id: "paper" };
  const second = { application_id: "005", criterion_id: "degree" };
  const other = { application_id: "5", criterion_id: "degree" };
  const general = { application_id: null, criterion_id: "sci" };
  assert.deepEqual(groupUnverifiable([first, other, general, second]), {
    applications: [["005", [first, second]], ["5", [other]]],
    general: [general],
  });
});

test("중첩된 OR에서 한 조건이 가능해도 바깥의 AND 조건은 필요하다", () => {
  const or = { op: "or", items: [{ id: "field" }, { id: "sci" }] };
  const group = { op: "and", items: [or, { id: "degree" }] };
  assert.equal(canConfirmGroup(group, new Set(["sci"])), true);
  assert.equal(canConfirmGroup(group, new Set(["field", "sci"])), false);
  assert.equal(canConfirmGroup(group, new Set(["degree"])), false);
});
