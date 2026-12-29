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
    <div className="criteria-card">
      <div className="criteria-header">
        <div>
          <h3 className="criteria-title">
            검색 조건 확인 {draft.docName ? `· ${draft.docName}` : ""}
          </h3>
          <p className="criteria-sub">
            기준일 {draft.baseDate} · 필수 조건 {draft.logic} 조합
          </p>
        </div>
        {draft.docId && onOpenDocCompare && (
          <button type="button" className="btn-ghost-sm" onClick={onOpenDocCompare}>
            문서 원문 비교
          </button>
        )}
      </div>

      <div className="criteria-body">
        <div className="criteria-section">
          <div className="criteria-section-head">
            <span>필수 조건</span>
            <span>{activeMandatoryCount}개</span>
          </div>
          <div className="criteria-list">
            {draft.mandatory.map((item) => (
              <div key={item.id} className="criteria-row">
                <label className="criteria-check">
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
                    className="criteria-del"
                    onClick={() => removeItem("mandatory", item.id)}
                  >
                    삭제
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="criteria-section">
          <div className="criteria-section-head">
            <span>우대 조건</span>
            <span>{draft.preferred.filter((p) => p.enabled).length}개</span>
          </div>
          <div className="criteria-list">
            {draft.preferred.length === 0 ? (
              <span className="pool-empty" style={{ padding: 0 }}>
                없음
              </span>
            ) : (
              draft.preferred.map((item) => (
                <div key={item.id} className="criteria-row">
                  <label className="criteria-check">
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
                      className="criteria-del"
                      onClick={() => removeItem("preferred", item.id)}
                    >
                      삭제
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>

        {draft.unverified && draft.unverified.length > 0 && (
          <div className="criteria-section unverified">
            <div className="criteria-section-head">
              <span>DB 확인 불가</span>
              <span>{draft.unverified.length}건</span>
            </div>
            <div className="criteria-list">
              {draft.unverified.map((item) => (
                <div key={item.id} className="criteria-row">
                  <div>
                    <strong>{item.label}</strong>
                    <div style={{ fontSize: "11.5px", color: "#8a8a85", marginTop: "2px" }}>
                      {item.reason}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {!isConfirmed && (
          <form className="criteria-add-row" onSubmit={addItem}>
            <select
              value={newType}
              onChange={(e) => setNewType(e.target.value)}
              aria-label="조건 구분"
            >
              <option value="mandatory">필수 추가</option>
              <option value="preferred">우대 추가</option>
            </select>
            <input
              type="text"
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              placeholder="조건 입력 (예: 최근 3년 SCIE 3편 이상)"
            />
            <button type="submit" className="btn-secondary">
              추가
            </button>
          </form>
        )}

        {pendingRebuildConfirm && !isConfirmed && (
          <div className="criteria-guard" role="alert">
            <strong>필수 조건을 변경해 새 기본 후보군을 만들까요?</strong>
            <span style={{ color: "#575754" }}>
              취소하면 기존 기본 후보군과 R1/R2 이력이 그대로 유지됩니다.
            </span>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setPendingRebuildConfirm(false)}
              >
                취소
              </button>
              <button type="button" className="btn-primary" onClick={handleConfirmClick}>
                새 기본 후보군 생성
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="criteria-footer">
        {isConfirmed ? (
          <span className="confirmed-stamp">조건 확정 완료</span>
        ) : (
          !pendingRebuildConfirm && (
            <button
              type="button"
              className="btn-primary"
              disabled={activeMandatoryCount === 0}
              onClick={handleConfirmClick}
            >
              조건 확정 및 검색
            </button>
          )
        )}
      </div>
    </div>
  );
}
