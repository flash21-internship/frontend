import { useState } from "react";

export default function CriteriaCard({
  criteria,
  hasExistingPool,
  onConfirm,
  onOpenDocCompare,
}) {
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
          <button
            type="button"
            className="btn-primary"
            disabled={activeMandatoryCount === 0}
            onClick={handleConfirmClick}
          >
            이 조건으로 1차 기본 후보 확정하기
          </button>
        )}
      </div>
    </section>
  );
}
