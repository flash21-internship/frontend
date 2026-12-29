import { useState } from "react";
import CriteriaCard from "../components/CriteriaCard.jsx";
import { MAX_CONTEXT_TOKENS, MOCK_PROFESSORS } from "../data/mockData.js";

/**
 * 시안 D: 다크 커맨드 콘솔 (High-Density Dark Operational Console)
 * - Linear / Cursor Dark 감성의 고밀도 리서치 콘솔
 */
export default function VariantD({ state, actions }) {
  const {
    conversations,
    activeConv,
    activeResult,
    selectedProfId,
    inputText,
    contextRatio,
    isContextLocked,
    systemStatus,
  } = state;

  const [rightTab, setRightTab] = useState("table");
  const { basePool, results, activeResultId, uploadedDoc, messages } = activeConv;

  const displayedRows = activeResult
    ? activeResult.rows
    : basePool
      ? basePool.rows
      : MOCK_PROFESSORS;

  const selectedProf =
    displayedRows.find((p) => p.id === selectedProfId) || displayedRows[0] || null;

  return (
    <div className="vd-shell">
      <header className="vd-header">
        <div className="vd-header-left">
          <span className="vd-brand">FLASH21 // FACULTY SEARCH</span>
          <select
            className="vd-select"
            value={activeConv.id}
            onChange={(e) => actions.onSelectConv(e.target.value)}
          >
            {conversations.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
          <button type="button" className="vd-btn-ghost" onClick={actions.onNewChat}>
            + NEW
          </button>
        </div>

        <div className="vd-header-right">
          <span className={`vd-mono ${isContextLocked ? "danger" : ""}`}>
            CTX {Math.round(contextRatio * 100)}% [{activeConv.contextTokens.toLocaleString()}/
            {MAX_CONTEXT_TOKENS.toLocaleString()}]
          </span>
          {!isContextLocked && (
            <button
              type="button"
              className="vd-btn-ghost"
              onClick={actions.onSimulateContextFull}
            >
              LIMIT TEST
            </button>
          )}
          <span className="vd-mono">
            {systemStatus.live ? "LIVE API" : "MOCK DB"}
          </span>
        </div>
      </header>

      <div className="vd-main">
        {/* Left Command & Chat Pane */}
        <section className="vd-left">
          <div className="vd-pane-head">
            <span>QUERY CONSOLE</span>
            <span className="vd-mono">
              SCOPE: {activeResult ? activeResult.id : basePool ? `BASE_V${basePool.version}` : "ALL_DB"}
            </span>
          </div>

          <div className="vd-feed">
            {messages.length === 0 ? (
              <div className="vd-empty">
                <div className="vd-empty-t">채용 조건 질의 또는 공고 문서 입력</div>
                <div className="vd-quick-col">
                  <button
                    type="button"
                    className="vd-quick-btn"
                    onClick={() => {
                      actions.onDocumentUpload("2026_상반기_AI학부_전임교원_채용공고.pdf");
                      setRightTab("doc");
                    }}
                  >
                    <span>/upload 2026_AI학부_채용공고.pdf</span>
                    <span className="vd-tag-doc">DOC</span>
                  </button>
                  <button
                    type="button"
                    className="vd-quick-btn"
                    onClick={() => actions.onSendPrompt("전자과, 컴공과 교수 채용 조건 검색해줘")}
                  >
                    <span>/search 전자과, 컴공과 교수 조건 추출</span>
                    <span className="vd-tag-db">DB</span>
                  </button>
                  <button
                    type="button"
                    className="vd-quick-btn"
                    onClick={() =>
                      actions.onSendPrompt("최근 3년 SCIE 2편 이상, AI 관련 박사 교수 찾아줘")
                    }
                  >
                    <span>/search 최근 3년 SCIE 2편 이상</span>
                    <span className="vd-tag-db">DB</span>
                  </button>
                </div>
              </div>
            ) : (
              messages.map((m) => (
                <div key={m.id} className={`vd-msg ${m.role}`}>
                  <div className="vd-msg-head">
                    <span className={`vd-src ${m.source || "user"}`}>
                      {m.role === "user"
                        ? "> USER"
                        : m.source === "db"
                          ? "DB_SEARCH"
                          : m.source === "doc"
                            ? "DOC_RAG"
                            : "AI_GENERAL"}
                    </span>
                    <span className="vd-mono">{m.time}</span>
                  </div>
                  <p className="vd-msg-txt">{m.text}</p>
                  {m.criteriaDraft && (
                    <div className="vd-criteria-wrap">
                      <CriteriaCard
                        criteria={m.criteriaDraft}
                        hasExistingPool={Boolean(basePool)}
                        onConfirm={(confirmed) => actions.onConfirmCriteria(m.id, confirmed)}
                        onOpenDocCompare={uploadedDoc ? () => setRightTab("doc") : null}
                      />
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="vd-composer-wrap">
            {isContextLocked ? (
              <div className="vd-lock">
                <strong>16K CONTEXT LOCKED</strong>
                <button
                  type="button"
                  className="vd-btn-accent"
                  onClick={actions.onContinueInNewChat}
                >
                  요약 후 새 세션 이어가기 →
                </button>
              </div>
            ) : (
              <form
                className="vd-composer"
                onSubmit={(e) => {
                  e.preventDefault();
                  actions.onSendPrompt(inputText);
                }}
              >
                <button
                  type="button"
                  className="vd-btn-ghost"
                  onClick={() => {
                    actions.onDocumentUpload("2026_상반기_AI학부_전임교원_채용공고.pdf");
                    setRightTab("doc");
                  }}
                  title="채용 공고 PDF 업로드"
                >
                  +PDF
                </button>
                <input
                  type="text"
                  value={inputText}
                  onChange={(e) => actions.onChangeInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (
                      e.key === "Enter" &&
                      !e.nativeEvent.isComposing &&
                      e.keyCode !== 229
                    ) {
                      e.preventDefault();
                      actions.onSendPrompt(inputText);
                    }
                  }}
                  placeholder="조건 입력 (예: 전자과, 컴공과 / SCIE 4편 이상)..."
                />
                <button
                  type="submit"
                  className="vd-btn-accent"
                  disabled={!inputText.trim()}
                >
                  RUN
                </button>
              </form>
            )}
          </div>
        </section>

        {/* Right High-Density Table & Evidence Console */}
        <section className="vd-right">
          <div className="vd-tabs-bar">
            <div className="vd-tabs">
              {!basePool ? (
                <button
                  type="button"
                  className={`vd-tab ${rightTab === "table" ? "active" : ""}`}
                  onClick={() => setRightTab("table")}
                >
                  ALL_DB [{MOCK_PROFESSORS.length}]
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className={`vd-tab ${rightTab === "table" && !activeResultId ? "active" : ""}`}
                    onClick={() => {
                      setRightTab("table");
                      if (activeResultId) actions.onResetToBasePool();
                    }}
                  >
                    BASE_V{basePool.version} [{basePool.totalCount}]
                  </button>
                  {results.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      className={`vd-tab ${rightTab === "table" && activeResultId === r.id ? "active" : ""}`}
                      onClick={() => {
                        setRightTab("table");
                        actions.onSelectResultId(r.id);
                      }}
                    >
                      {r.id}: {r.label} [{r.rows.length}]
                    </button>
                  ))}
                </>
              )}
              {uploadedDoc && (
                <button
                  type="button"
                  className={`vd-tab ${rightTab === "doc" ? "active" : ""}`}
                  onClick={() => setRightTab("doc")}
                >
                  DOC_DIFF
                </button>
              )}
            </div>

            {basePool && activeResultId && (
              <button
                type="button"
                className="vd-btn-ghost"
                onClick={() => {
                  setRightTab("table");
                  actions.onResetToBasePool();
                }}
              >
                ↩ RESET TO BASE
              </button>
            )}
          </div>

          {rightTab === "doc" && uploadedDoc ? (
            <div className="vd-doc-panel">
              <div className="vd-mono" style={{ marginBottom: "10px", color: "#2dd4bf" }}>
                FILE: {uploadedDoc.fileName}
              </div>
              {uploadedDoc.excerpts.map((ex) => (
                <div key={ex.id} className="vd-doc-card">
                  <div className="vd-mono" style={{ color: "#2dd4bf" }}>
                    {ex.page}
                  </div>
                  <p>“{ex.text}”</p>
                  <div className="vd-doc-map">→ {ex.mappedCriterion}</div>
                </div>
              ))}
            </div>
          ) : (
            <div className="vd-right-split">
              <div className="vd-table-wrap">
                <table className="vd-table">
                  <thead>
                    <tr>
                      <th>ID</th>
                      <th>교수</th>
                      <th>소속 · 학과</th>
                      <th>직급</th>
                      <th>연구 분야</th>
                      <th>SCIE</th>
                      <th>박사</th>
                    </tr>
                  </thead>
                  <tbody>
                    {displayedRows.map((p) => (
                      <tr
                        key={p.id}
                        className={selectedProf?.id === p.id ? "selected" : ""}
                        onClick={() => actions.onSelectProfId(p.id)}
                      >
                        <td className="vd-mono">{p.id}</td>
                        <td style={{ fontWeight: 600 }}>{p.name}</td>
                        <td>
                          {p.affiliation} <span className="vd-muted">· {p.department}</span>
                        </td>
                        <td>{p.rank}</td>
                        <td>{p.researchAreas.join(" / ")}</td>
                        <td className="vd-mono">{p.recent3yScieCount}편</td>
                        <td className="vd-mono">{p.phdYear}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {selectedProf && (
                <div className="vd-evidence">
                  <div className="vd-pane-head">
                    <span>
                      EVIDENCE // {selectedProf.name} ({selectedProf.id})
                    </span>
                    <span className="vd-mono">{selectedProf.papers.length} PAPERS</span>
                  </div>
                  <div className="vd-evidence-grid">
                    <div>
                      <div className="vd-mono" style={{ marginBottom: "6px" }}>
                        MATCHED CRITERIA
                      </div>
                      <div className="vd-chips">
                        {selectedProf.matchedCriteria.map((c) => (
                          <span key={c} className="vd-ok-chip">
                            ✓ {c}
                          </span>
                        ))}
                      </div>
                      {selectedProf.unverifiedCriteria.length > 0 && (
                        <div className="vd-warn-chip">
                          UNVERIFIED: {selectedProf.unverifiedCriteria.join(", ")}
                        </div>
                      )}
                    </div>

                    <div className="vd-papers">
                      {selectedProf.papers.map((pap) => (
                        <div key={pap.id} className="vd-paper">
                          <div className="vd-paper-t">{pap.title}</div>
                          <div className="vd-mono">
                            {pap.id} · {pap.journal} · {pap.year} · {pap.role} · 저자:{" "}
                            {pap.coAuthors.join(", ")}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
