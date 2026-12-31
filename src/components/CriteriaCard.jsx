import { useEffect, useMemo, useRef, useState } from "react";
import {
  RULE_FIELD_OPTIONS,
  buildEditPayload,
  canConfirmGroup,
  cloneCriteriaDraft,
  collectGroupRules,
  collectRuleMap,
  createStructuredRule,
  formatRuleLabel,
  isFirstAuthorCount,
  isReadOnlyRule,
  removeRuleFromGroup,
  updateRuleInGroup,
  validateCriteriaDraft,
} from "../utils/criteriaModel.js";
import { evaluateLiveConfirmGate } from "../utils/liveHistory.js";

function LiveCriteriaCard({
  criteria,
  hasExistingPool,
  scopeOptions = null,
  partialWarning = null,
  busy = false,
  errorMessage = "",
  onSaveEdit,
  onConfirm,
  onCancel,
}) {
  const [edited, setEdited] = useState(() => cloneCriteriaDraft(criteria));
  const [selectedScopeKey, setSelectedScopeKey] = useState(
    () => (scopeOptions && scopeOptions[0]?.key) || "initial"
  );
  const [targetGroup, setTargetGroup] = useState("required");
  const [newField, setNewField] = useState("research_field");
  const [newValue, setNewValue] = useState("");
  const [newYears, setNewYears] = useState("2");
  const [newMajor, setNewMajor] = useState("");
  const [newLevel, setNewLevel] = useState("박사");
  const [newWorkplace, setNewWorkplace] = useState("");
  const [newMinYears, setNewMinYears] = useState("5");
  const [localError, setLocalError] = useState("");
  const [pendingPartialReconfirm, setPendingPartialReconfirm] = useState(false);
  const [approvedPartialKey, setApprovedPartialKey] = useState(null);
  const [pendingRebuildConfirm, setPendingRebuildConfirm] = useState(false);
  const reviewBtnRef = useRef(null);
  const submittedRef = useRef(false);

  useEffect(() => {
    if (!busy) {
      submittedRef.current = false;
    }
  }, [busy]);

  useEffect(() => {
    if (pendingPartialReconfirm) {
      reviewBtnRef.current?.focus();
    }
  }, [pendingPartialReconfirm]);

  const editPayload = useMemo(
    () => buildEditPayload(criteria, edited),
    [criteria, edited]
  );
  const isDirty = Boolean(editPayload);
  const requiredRules = useMemo(
    () => collectGroupRules(edited.required),
    [edited.required]
  );
  const ruleMap = useMemo(() => collectRuleMap(edited), [edited]);
  const unverifiableIds = useMemo(
    () => new Set((criteria.unverifiable || []).map((u) => u.criterion_id)),
    [criteria.unverifiable]
  );
  const hasRequiredUnverifiable = !canConfirmGroup(edited.required, unverifiableIds);

  function handleRuleValueChange(scope, rule, rawVal) {
    setLocalError("");
    let patch;
    if (rule.field === "research_field") {
      patch = { value: rawVal };
    } else if (rule.field === "degree") {
      patch = { value: { ...(rule.value || {}), ...rawVal } };
    } else if (rule.field === "career") {
      const nextValue = { ...(rule.value || {}), ...rawVal };
      if (Object.prototype.hasOwnProperty.call(rawVal, "min_years")) {
        const parsed = Number.parseInt(rawVal.min_years, 10);
        nextValue.min_years = Number.isNaN(parsed)
          ? 1
          : Math.max(1, Math.min(100, parsed));
      }
      patch = { value: nextValue };
    } else {
      const parsed = Number.parseInt(rawVal, 10);
      patch = { value: Number.isNaN(parsed) ? 0 : Math.max(0, parsed) };
    }
    if (scope === "required") {
      setEdited((prev) => ({
        ...prev,
        required: updateRuleInGroup(prev.required, rule.id, patch),
      }));
    } else {
      setEdited((prev) => ({
        ...prev,
        preferred: (prev.preferred || []).map((r) =>
          r.id === rule.id ? { ...r, ...patch } : r
        ),
      }));
    }
  }

  function handleRuleYearsChange(scope, rule, rawYears) {
    setLocalError("");
    const parsed = Number.parseInt(rawYears, 10);
    const years = Number.isNaN(parsed) ? 1 : Math.max(1, Math.min(100, parsed));
    if (scope === "required") {
      setEdited((prev) => ({
        ...prev,
        required: updateRuleInGroup(prev.required, rule.id, { years }),
      }));
    } else {
      setEdited((prev) => ({
        ...prev,
        preferred: (prev.preferred || []).map((r) =>
          r.id === rule.id ? { ...r, years } : r
        ),
      }));
    }
  }

  function handleRemoveRule(scope, ruleId) {
    setLocalError("");
    if (scope === "required") {
      if (requiredRules.length <= 1) {
        setLocalError("필수 조건은 최소 1개 이상 필요합니다.");
        return;
      }
      setEdited((prev) => ({
        ...prev,
        required: removeRuleFromGroup(prev.required, ruleId),
      }));
    } else {
      setEdited((prev) => ({
        ...prev,
        preferred: (prev.preferred || []).filter((r) => r.id !== ruleId),
      }));
    }
  }

  function handleAddRule(e) {
    e.preventDefault();
    setLocalError("");
    const preferredCount = (edited.preferred || []).length;
    if (requiredRules.length + preferredCount >= 40) {
      setLocalError("전체 조건은 최대 40개까지 등록할 수 있습니다.");
      return;
    }
    if (targetGroup === "preferred" && preferredCount >= 20) {
      setLocalError("우대 조건은 최대 20개까지 등록할 수 있습니다.");
      return;
    }
    const existingIds = [
      ...requiredRules.map((r) => r.id),
      ...(edited.preferred || []).map((r) => r.id),
    ];
    try {
      const rule = createStructuredRule({
        field: newField,
        value: newValue,
        years: newYears,
        major: newMajor,
        level: newLevel,
        workplace: newWorkplace,
        minYears: newMinYears,
        existingIds,
      });
      if (targetGroup === "required") {
        setEdited((prev) => ({
          ...prev,
          required: {
            ...prev.required,
            items: [...prev.required.items, rule],
          },
        }));
      } else {
        setEdited((prev) => ({
          ...prev,
          preferred: [...(prev.preferred || []), rule],
        }));
      }
      setNewValue("");
      setNewMajor("");
      setNewWorkplace("");
    } catch (err) {
      setLocalError(err.message);
    }
  }

  function handleSaveClick() {
    setLocalError("");
    const check = validateCriteriaDraft(edited);
    if (!check.ok) {
      setLocalError(check.error);
      return;
    }
    onSaveEdit(check.sanitized);
  }

  const selectedScopeOption = useMemo(() => {
    if (!scopeOptions || scopeOptions.length === 0) {
      return { key: "initial", label: "첫 검색 (기본 후보군 생성)", cardHint: "전체 조건", scope: { type: "initial" } };
    }
    return scopeOptions.find((opt) => opt.key === selectedScopeKey) || scopeOptions[0];
  }, [scopeOptions, selectedScopeKey]);

  const currentApprovalKey = `${criteria.draft_id}:${criteria.revision}:${selectedScopeOption.key}`;

  function submitConfirmed(check) {
    if (busy || submittedRef.current) return;
    submittedRef.current = true;
    setPendingPartialReconfirm(false);
    setPendingRebuildConfirm(false);
    setApprovedPartialKey(null);
    onConfirm(check.sanitized, { scope: selectedScopeOption.scope });
  }

  function handleConfirmClick({ explicitPartialProceed = false, explicitRebuildProceed = false } = {}) {
    if (busy || submittedRef.current) return;
    setLocalError("");
    const check = validateCriteriaDraft(edited);
    if (!check.ok) {
      setLocalError(check.error);
      return;
    }
    const nextApprovedPartialKey = explicitPartialProceed
      ? currentApprovalKey
      : approvedPartialKey;
    const gate = evaluateLiveConfirmGate({
      hasRequiredUnverifiable,
      hasPartialWarning: Boolean(partialWarning),
      hasExistingPool,
      scopeType: selectedScopeOption.scope?.type || "initial",
      approvedPartialKey: nextApprovedPartialKey,
      currentApprovalKey,
      confirmedRebuild: explicitRebuildProceed || pendingRebuildConfirm,
    });

    if (gate === "blocked_unverifiable") {
      setLocalError("DB에서 확인할 수 없는 필수 조건이 있어 확정할 수 없습니다. 해당 조건을 수정하거나 삭제해 주세요.");
      return;
    }
    if (gate === "need_partial_reconfirm") {
      setPendingPartialReconfirm(true);
      setPendingRebuildConfirm(false);
      return;
    }
    if (gate === "need_rebuild_confirm") {
      if (explicitPartialProceed) {
        setApprovedPartialKey(currentApprovalKey);
      }
      setPendingPartialReconfirm(false);
      setPendingRebuildConfirm(true);
      return;
    }
    submitConfirmed(check);
  }

  function renderRuleRow(rule, scope) {
    const isUnverifiable = unverifiableIds.has(rule.id);
    return (
      <div key={rule.id} className="criteria-item criteria-rule-edit">
        <div className="criteria-rule-main">
          <div className="criteria-rule-label">
            <span>{formatRuleLabel(rule)}</span>
            {isUnverifiable && (
              <span className="unverifiable-inline-badge">확인 불가</span>
            )}
          </div>
          <div className="criteria-rule-inputs">
            {isReadOnlyRule(rule.field) ? null : rule.field === "research_field" ? (
              <input
                type="text"
                className="criteria-mini-input"
                aria-label={`${rule.id} 연구 분야`}
                value={rule.value}
                disabled={busy}
                onChange={(e) => handleRuleValueChange(scope, rule, e.target.value)}
              />
            ) : rule.field === "degree" ? (
              <>
                <label className="criteria-inline-field">
                  <span>전공</span>
                  <input
                    type="text"
                    className="criteria-mini-input"
                    aria-label={`${rule.id} 전공`}
                    value={rule.value?.major ?? ""}
                    disabled={busy}
                    onChange={(e) =>
                      handleRuleValueChange(scope, rule, { major: e.target.value })
                    }
                  />
                </label>
                <label className="criteria-inline-field">
                  <span>학위</span>
                  <input
                    type="text"
                    className="criteria-num-input"
                    aria-label={`${rule.id} 학위 구분`}
                    value={rule.value?.level ?? ""}
                    disabled={busy}
                    onChange={(e) =>
                      handleRuleValueChange(scope, rule, { level: e.target.value })
                    }
                  />
                </label>
              </>
            ) : rule.field === "career" ? (
              <>
                <label className="criteria-inline-field">
                  <span>근무처</span>
                  <input
                    type="text"
                    className="criteria-mini-input"
                    aria-label={`${rule.id} 근무처`}
                    value={rule.value?.workplace ?? ""}
                    disabled={busy}
                    onChange={(e) =>
                      handleRuleValueChange(scope, rule, { workplace: e.target.value })
                    }
                  />
                </label>
                <label className="criteria-inline-field">
                  <input
                    type="number"
                    min={1}
                    max={100}
                    className="criteria-num-input"
                    aria-label={`${rule.id} 최소 경력 연수`}
                    value={rule.value?.min_years ?? 1}
                    disabled={busy}
                    onChange={(e) =>
                      handleRuleValueChange(scope, rule, { min_years: e.target.value })
                    }
                  />
                  <span>년 이상</span>
                </label>
              </>
            ) : (
              <>
                {isFirstAuthorCount(rule.field) && (
                  <label className="criteria-inline-field">
                    <span>최근</span>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      className="criteria-num-input"
                      aria-label={`${rule.id} 기간(년)`}
                      value={rule.years ?? 2}
                      disabled={busy}
                      onChange={(e) =>
                        handleRuleYearsChange(scope, rule, e.target.value)
                      }
                    />
                    <span>년</span>
                  </label>
                )}
                <label className="criteria-inline-field">
                  <input
                    type="number"
                    min={0}
                    max={100000}
                    className="criteria-num-input"
                    aria-label={`${rule.id} 최소 편수`}
                    value={rule.value}
                    disabled={busy}
                    onChange={(e) => handleRuleValueChange(scope, rule, e.target.value)}
                  />
                  <span>편 이상</span>
                </label>
              </>
            )}
          </div>
        </div>
        <button
          type="button"
          className="btn-danger-outline"
          disabled={busy || (scope === "required" && requiredRules.length <= 1)}
          onClick={() => handleRemoveRule(scope, rule.id)}
        >
          삭제
        </button>
      </div>
    );
  }

  function renderGroup(group, depth = 0) {
    if (!group || !Array.isArray(group.items)) return null;
    const isOr = group.op === "or";
    return (
      <div className={depth > 0 ? "criteria-or-group" : ""}>
        {depth > 0 && (
          <div className="criteria-group-badge">
            {isOr ? "아래 조건 중 하나 이상 충족 (OR)" : "아래 조건 모두 충족 (AND)"}
          </div>
        )}
        {group.items.map((item, idx) =>
          Array.isArray(item.items) ? (
            <div key={`grp-${depth}-${idx}`}>{renderGroup(item, depth + 1)}</div>
          ) : (
            renderRuleRow(item, "required")
          )
        )}
      </div>
    );
  }

  return (
    <section className="criteria-panel" aria-label="2단계 채용 조건 확인 및 확정">
      <div className="criteria-panel-head">
        <div>
          <h2 className="criteria-panel-title">
            2단계 · 추출된 채용 조건 초안 확인 (버전 {criteria.revision})
            {scopeOptions && scopeOptions.length > 1 && (
              <span className="criteria-scope-chip">{selectedScopeOption.cardHint}</span>
            )}
          </h2>
          <p className="criteria-panel-sub">
            {selectedScopeOption.scope?.type === "initial"
              ? "필수 조건을 확인·수정한 뒤 확정하면 백엔드 검색 API로 1차 기본 후보를 조회합니다."
              : "선택한 범위 안에서 추가 조건으로 후보를 좁힙니다. 기본 후보군 밖 지원서는 포함되지 않습니다."}
          </p>
        </div>

        <label className="criteria-date-row">
          <span>기준일:</span>
          <input
            type="date"
            className="criteria-date-input"
            value={edited.as_of || ""}
            disabled={busy}
            onChange={(e) =>
              setEdited((prev) => ({ ...prev, as_of: e.target.value }))
            }
          />
        </label>
      </div>

      {(errorMessage || localError) && (
        <div className="criteria-alert-wrap">
          <div className="login-alert" role="alert">
            {errorMessage || localError}
          </div>
        </div>
      )}

      <div className="criteria-3col">
        <div className="criteria-col">
          <div className="criteria-col-head">
            <span>
              필수 조건 ({edited.required?.op === "or" ? "하나 이상" : "모두 충족"})
            </span>
            <span>{requiredRules.length}건</span>
          </div>
          {renderGroup(edited.required, 0)}
        </div>

        <div className="criteria-col">
          <div className="criteria-col-head">
            <span>우대 조건 (충족 여부 표시)</span>
            <span>{(edited.preferred || []).length}건</span>
          </div>
          {!edited.preferred || edited.preferred.length === 0 ? (
            <div style={{ fontSize: "0.82rem", color: "#58616A" }}>
              등록된 우대 조건이 없습니다. 아래에서 추가할 수 있습니다.
            </div>
          ) : (
            edited.preferred.map((rule) => renderRuleRow(rule, "preferred"))
          )}
        </div>

        <div className="criteria-col unverified">
          <div className="criteria-col-head">
            <span>DB 확인 불가 항목</span>
            <span>{(criteria.unverifiable || []).length}건</span>
          </div>
          {!criteria.unverifiable || criteria.unverifiable.length === 0 ? (
            <div style={{ fontSize: "0.82rem", color: "#58616A" }}>
              모든 조건이 조회 가능합니다.
            </div>
          ) : (
            criteria.unverifiable.map((item, idx) => {
              const linked = ruleMap.get(item.criterion_id);
              return (
                <div key={`${item.criterion_id}-${idx}`} className="criteria-item">
                  <div>
                    <strong style={{ fontWeight: 700 }}>
                      {linked ? formatRuleLabel(linked) : item.criterion_id}
                    </strong>
                    <div
                      style={{
                        fontSize: "0.765rem",
                        color: "#8A5300",
                        marginTop: "3px",
                      }}
                    >
                      {item.reason}
                    </div>
                  </div>
                </div>
              );
            })
          )}
          {hasRequiredUnverifiable && (
            <div style={{ fontSize: "0.765rem", color: "#B91C1C", fontWeight: 700 }}>
              확인 불가한 필수 조건을 삭제하거나 수정해야 확정할 수 있습니다.
            </div>
          )}
        </div>
      </div>

      <form className="criteria-add-bar" onSubmit={handleAddRule}>
        <select
          value={targetGroup}
          onChange={(e) => setTargetGroup(e.target.value)}
          disabled={busy}
          aria-label="추가할 조건 구분"
        >
          <option value="required">필수 조건에 추가</option>
          <option value="preferred">우대 조건에 추가</option>
        </select>

        <select
          value={newField}
          onChange={(e) => setNewField(e.target.value)}
          disabled={busy}
          aria-label="조건 항목 종류"
        >
          {RULE_FIELD_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        {newField === "degree" ? (
          <>
            <input
              type="text"
              value={newMajor}
              disabled={busy}
              onChange={(e) => setNewMajor(e.target.value)}
              aria-label="전공"
              placeholder="전공 (예: 컴퓨터공학)"
            />
            <input
              type="text"
              className="criteria-mini-input"
              value={newLevel}
              disabled={busy}
              onChange={(e) => setNewLevel(e.target.value)}
              aria-label="학위 구분"
              placeholder="학위 (예: 박사)"
            />
          </>
        ) : newField === "career" ? (
          <>
            <input
              type="text"
              value={newWorkplace}
              disabled={busy}
              onChange={(e) => setNewWorkplace(e.target.value)}
              aria-label="근무처 구분"
              placeholder="근무처 구분 (예: 산업체)"
            />
            <input
              type="number"
              min={1}
              max={100}
              className="criteria-num-input"
              value={newMinYears}
              disabled={busy}
              onChange={(e) => setNewMinYears(e.target.value)}
              aria-label="최소 경력 연수"
              placeholder="년"
            />
          </>
        ) : (
          <>
            {isFirstAuthorCount(newField) && (
              <input
                type="number"
                min={1}
                max={100}
                className="criteria-num-input"
                value={newYears}
                disabled={busy}
                onChange={(e) => setNewYears(e.target.value)}
                aria-label="기간(년)"
                placeholder="년"
              />
            )}

            <input
              type={newField === "research_field" ? "text" : "number"}
              min={newField === "research_field" ? undefined : 0}
              value={newValue}
              disabled={busy}
              onChange={(e) => setNewValue(e.target.value)}
              placeholder={
                newField === "research_field"
                  ? "분야명 (예: 인공지능, 로봇)"
                  : "최소 편수 (예: 2)"
              }
            />
          </>
        )}

        <button type="submit" className="btn-secondary" disabled={busy}>
          조건 추가
        </button>
      </form>

      {scopeOptions && scopeOptions.length > 1 && (
        <fieldset className="criteria-scope-selector" disabled={busy}>
          <legend className="criteria-scope-legend">검색 적용 범위 선택</legend>
          <div className="criteria-scope-options">
            {scopeOptions.map((opt) => (
              <label
                key={opt.key}
                className={`criteria-scope-option ${
                  selectedScopeOption.key === opt.key ? "selected" : ""
                }`}
              >
                <input
                  type="radio"
                  name="confirm-scope"
                  value={opt.key}
                  checked={selectedScopeOption.key === opt.key}
                  onChange={() => {
                    setSelectedScopeKey(opt.key);
                    setApprovedPartialKey(null);
                    setPendingPartialReconfirm(false);
                    setPendingRebuildConfirm(false);
                  }}
                />
                <span>{opt.label}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {partialWarning && (
        <div className="criteria-partial-warning" role="alert">
          <div className="criteria-partial-warning-head">
            <span className="criteria-partial-warning-badge">주의 · 일부 조건 누락</span>
            <strong>일부 조건이 반영되지 않았습니다</strong>
          </div>
          <p className="criteria-partial-warning-notice">{partialWarning.notice}</p>
        </div>
      )}

      {pendingPartialReconfirm && (
        <div
          className="criteria-guard-box partial-reconfirm"
          role="region"
          aria-label="일부 조건 누락 재확인"
        >
          <div>
            <strong style={{ fontWeight: 700 }}>
              [재확인 필요] 표시된 조건만으로 검색을 진행할까요?
            </strong>
            <div style={{ fontSize: "0.82rem", color: "#8A5300", marginTop: "2px" }}>
              누락된 조건이 반영되지 않은 상태입니다. 조건을 다시 검토하거나 표시된 조건만으로
              검색할지 선택해 주세요.
            </div>
          </div>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <button
              ref={reviewBtnRef}
              type="button"
              className="btn-primary"
              disabled={busy}
              onClick={() => {
                setPendingPartialReconfirm(false);
                setApprovedPartialKey(null);
              }}
            >
              조건 다시 검토
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={busy || hasRequiredUnverifiable || requiredRules.length === 0}
              onClick={() => handleConfirmClick({ explicitPartialProceed: true })}
            >
              표시된 조건만으로 검색
            </button>
          </div>
        </div>
      )}

      {pendingRebuildConfirm && (
        <div className="criteria-guard-box" role="alert">
          <div>
            <strong style={{ fontWeight: 700 }}>
              필수 조건을 변경해 1차 기본 후보를 새로 구성할까요?
            </strong>
            <div style={{ fontSize: "0.82rem", color: "#8A5300", marginTop: "2px" }}>
              취소를 누르면 기존의 1차 기본 후보 목록과 검색 기록이 그대로 유지됩니다.
            </div>
          </div>
          <div style={{ display: "flex", gap: "8px" }}>
            <button
              type="button"
              className="btn-secondary"
              disabled={busy}
              onClick={() => setPendingRebuildConfirm(false)}
            >
              취소 (기존 유지)
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={busy || hasRequiredUnverifiable || requiredRules.length === 0}
              onClick={() => handleConfirmClick({ explicitRebuildProceed: true })}
            >
              새 기본 후보 확정하기
            </button>
          </div>
        </div>
      )}

      <div className="criteria-panel-foot">
        <span style={{ fontSize: "0.82rem", color: "#58616A" }}>
          AI는 조건 추출만 돕고, 최종 적격 판단은 담당자가 결정합니다.
        </span>

        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          {onCancel && (
            <button
              type="button"
              className="btn-danger-outline"
              disabled={busy}
              onClick={onCancel}
            >
              초안 취소
            </button>
          )}
          {onSaveEdit && isDirty && (
            <button
              type="button"
              className="btn-secondary"
              disabled={busy}
              onClick={handleSaveClick}
            >
              {busy ? "저장 중..." : "변경 저장"}
            </button>
          )}
          {!pendingRebuildConfirm && !pendingPartialReconfirm && (
            <button
              type="button"
              className="btn-primary"
              disabled={busy || hasRequiredUnverifiable || requiredRules.length === 0}
              onClick={() => handleConfirmClick()}
            >
              {busy
                ? "확정 및 검색 중..."
                : selectedScopeOption.scope?.type === "initial"
                  ? "이 조건으로 1차 기본 후보 확정 및 검색"
                  : "선택 범위로 추가 조건 확정 및 검색"}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

export default function CriteriaCard(props) {
  if (props.criteria && props.criteria.draft_id) {
    return <LiveCriteriaCard {...props} />;
  }

  const { criteria, hasExistingPool, onConfirm, onCancel, onOpenDocCompare } = props;
  const [draft, setDraft] = useState(criteria);
  const [newType, setNewType] = useState("mandatory");
  const [newLabel, setNewLabel] = useState("");
  const [pendingRebuildConfirm, setPendingRebuildConfirm] = useState(false);

  const isConfirmed = Boolean(criteria.confirmed);

  function toggleItem(group, id) {
    if (isConfirmed) return;
    setDraft((prev) => ({
      ...prev,
      [group]: prev[group].map((item) =>
        item.id === id ? { ...item, enabled: !item.enabled } : item
      ),
    }));
  }

  function removeItem(group, id) {
    if (isConfirmed) return;
    setDraft((prev) => ({
      ...prev,
      [group]: prev[group].filter((item) => item.id !== id),
    }));
  }

  function addItem(e) {
    e.preventDefault();
    const trimmed = newLabel.trim();
    if (!trimmed || isConfirmed) return;
    setDraft((prev) => ({
      ...prev,
      [newType]: [
        ...prev[newType],
        { id: `${newType}-${Date.now()}`, label: trimmed, enabled: true },
      ],
    }));
    setNewLabel("");
  }

  function handleConfirmClick() {
    if (hasExistingPool && !pendingRebuildConfirm) {
      setPendingRebuildConfirm(true);
      return;
    }
    setPendingRebuildConfirm(false);
    onConfirm(draft);
  }

  const activeMandatoryCount = draft.mandatory.filter((m) => m.enabled).length;

  return (
    <section className="criteria-panel" aria-label="2단계 채용 조건 확인 및 확정">
      <div className="criteria-panel-head">
        <div>
          <h2 className="criteria-panel-title">
            2단계 · 추출된 채용 조건을 확인해 주세요
            {draft.docName ? ` (${draft.docName})` : ""}
          </h2>
          <p className="criteria-panel-sub">
            기준일: {draft.baseDate} · 아래 필수 조건을 모두 만족하는 교수를 1차 기본 후보로
            고정합니다. 필요하면 체크를 해제하거나 조건을 직접 추가하세요.
          </p>
        </div>

        {draft.docId && onOpenDocCompare && (
          <button type="button" className="btn-secondary" onClick={onOpenDocCompare}>
            공고 원문과 나란히 비교하기
          </button>
        )}
      </div>

      <div className="criteria-3col">
        <div className="criteria-col">
          <div className="criteria-col-head">
            <span>필수 조건 (모두 충족)</span>
            <span>{activeMandatoryCount}건 선택</span>
          </div>
          {draft.mandatory.map((item) => (
            <div key={item.id} className="criteria-item">
              <label className="criteria-check-label">
                <input
                  type="checkbox"
                  checked={item.enabled}
                  disabled={isConfirmed}
                  onChange={() => toggleItem("mandatory", item.id)}
                />
                <span className={`criteria-text ${item.enabled ? "" : "disabled"}`}>
                  {item.label}
                </span>
              </label>
              {!isConfirmed && (
                <button
                  type="button"
                  className="btn-danger-outline"
                  onClick={() => removeItem("mandatory", item.id)}
                >
                  삭제
                </button>
              )}
            </div>
          ))}
        </div>

        <div className="criteria-col">
          <div className="criteria-col-head">
            <span>우대 조건 (상단 우선 정렬)</span>
            <span>{draft.preferred.filter((p) => p.enabled).length}건 선택</span>
          </div>
          {draft.preferred.length === 0 ? (
            <div style={{ fontSize: "0.82rem", color: "#58616A" }}>
              등록된 우대 조건이 없습니다. 아래에서 추가할 수 있습니다.
            </div>
          ) : (
            draft.preferred.map((item) => (
              <div key={item.id} className="criteria-item">
                <label className="criteria-check-label">
                  <input
                    type="checkbox"
                    checked={item.enabled}
                    disabled={isConfirmed}
                    onChange={() => toggleItem("preferred", item.id)}
                  />
                  <span className={`criteria-text ${item.enabled ? "" : "disabled"}`}>
                    {item.label}
                  </span>
                </label>
                {!isConfirmed && (
                  <button
                    type="button"
                    className="btn-danger-outline"
                    onClick={() => removeItem("preferred", item.id)}
                  >
                    삭제
                  </button>
                )}
              </div>
            ))
          )}
        </div>

        <div className="criteria-col unverified">
          <div className="criteria-col-head">
            <span>DB 확인 불가 항목</span>
            <span>{draft.unverified?.length || 0}건</span>
          </div>
          {!draft.unverified || draft.unverified.length === 0 ? (
            <div style={{ fontSize: "0.82rem", color: "#58616A" }}>
              모든 조건이 DB에서 확인 가능합니다.
            </div>
          ) : (
            draft.unverified.map((item) => (
              <div key={item.id} className="criteria-item">
                <div>
                  <strong style={{ fontWeight: 700 }}>{item.label}</strong>
                  <div style={{ fontSize: "0.765rem", color: "#8A5300", marginTop: "3px" }}>
                    {item.reason}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {!isConfirmed && (
        <form className="criteria-add-bar" onSubmit={addItem}>
          <select
            value={newType}
            onChange={(e) => setNewType(e.target.value)}
            aria-label="추가할 조건 구분"
          >
            <option value="mandatory">필수 조건에 추가</option>
            <option value="preferred">우대 조건에 추가</option>
          </select>
          <input
            type="text"
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            placeholder="직접 조건 추가 (예: 전자과, 컴공과 / 최근 3년 SCIE 3편 이상 / 부교수)"
          />
          <button type="submit" className="btn-secondary">
            조건 추가
          </button>
        </form>
      )}

      {pendingRebuildConfirm && !isConfirmed && (
        <div className="criteria-guard-box" role="alert">
          <div>
            <strong style={{ fontWeight: 700 }}>
              필수 조건을 변경해 1차 기본 후보를 새로 구성할까요?
            </strong>
            <div style={{ fontSize: "0.82rem", color: "#8A5300", marginTop: "2px" }}>
              취소를 누르면 기존의 1차 기본 후보 목록과 추가 검색 기록이 그대로 유지됩니다.
            </div>
          </div>
          <div style={{ display: "flex", gap: "8px" }}>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setPendingRebuildConfirm(false)}
            >
              취소 (기존 유지)
            </button>
            <button type="button" className="btn-primary" onClick={handleConfirmClick}>
              새 기본 후보 확정하기
            </button>
          </div>
        </div>
      )}

      <div className="criteria-panel-foot">
        <span style={{ fontSize: "0.82rem", color: "#58616A" }}>
          AI는 조건에 맞는 후보 조회만 돕고, 최종 적격 판단은 담당자가 결정합니다.
        </span>

        {!isConfirmed && !pendingRebuildConfirm && (
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            {onCancel && (
              <button
                type="button"
                className="btn-danger-outline"
                onClick={onCancel}
              >
                초안 취소
              </button>
            )}
            <button
              type="button"
              className="btn-primary"
              disabled={activeMandatoryCount === 0}
              onClick={handleConfirmClick}
            >
              이 조건으로 1차 기본 후보 확정하기
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
