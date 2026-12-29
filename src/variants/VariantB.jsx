import { useState } from "react";
import CriteriaCard from "../components/CriteriaCard.jsx";
import { MAX_CONTEXT_TOKENS, MOCK_PROFESSORS } from "../data/mockData.js";

/**
 * 시안 B: 검색·필터 중심 데이터 포털 (Academic Search Directory)
 * - 채팅 사이드바 없이 상단 자연어 검색바 + 조건/이력 필터바 + 넓은 후보 표 + 우측 교수 상세 도시에
 */
export default function VariantB({ state, actions }) {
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

  const [showLog, setShowLog] = useState(false);
  const [rightMode, setRightMode] = useState("profile"); // 'profile' | 'doc'

  const { basePool, results, activeResultId, uploadedDoc, messages } = activeConv;
  const displayedRows = activeResult
    ? activeResult.rows
    : basePool
      ? basePool.rows
      : MOCK_PROFESSORS;

  const selectedProf =
    displayedRows.find((p) => p.id === selectedProfId) || displayedRows[0] || null;

  const pendingCriteriaMsg = [...messages]
    .reverse()
    .find((m) => m.criteriaDraft && !m.criteriaDraft.confirmed);

  const latestAssistantMsg = [...messages].reverse().find((m) => m.role === "assistant");

  const activeMandatory =
    basePool?.criteria?.mandatory?.filter((m) => m.enabled) || [];

  return (
    <div className="vb-shell">
      {/* Top Search & Command Header */}
      <header className="vb-header">
        <div className="vb-header-top">
          <div className="vb-brand">
            <span className="vb-brand-badge">FACULTY</span>
            <h1>교수 채용 검색 디렉터리</h1>
          </div>

          <div className="vb-header-controls">
            <select
              className="vb-select"
              value={activeConv.id}
              onChange={(e) => actions.onSelectConv(e.target.value)}
            >
              {conversations.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
            <button type="button" className="vb-btn-outline" onClick={actions.onNewChat}>
              + 새 세션
            </button>
            <span className="vb-ctx">
              컨텍스트 {Math.round(contextRatio * 100)}% ({activeConv.contextTokens.toLocaleString()}/
              {MAX_CONTEXT_TOKENS.toLocaleString()})
            </span>
            {!isContextLocked && (
              <button
                type="button"
                className="vb-btn-ghost"
                onClick={actions.onSimulateContextFull}
              >
                한도 테스트
              </button>
            )}
            <span className="vb-status-pill">
              {systemStatus.live ? "API 연결" : "Mock DB"}
            </span>
          </div>
        </div>

        {/* Prominent Natural-Language Search Bar */}
        {isContextLocked ? (
          <div className="vb-lock-strip">
            <span>
              <strong>16K 컨텍스트 한도 도달</strong> — 조건·후보군·이력을 유지한 채 새 세션으로
              이어갈 수 있습니다.
            </span>
            <button
              type="button"
              className="vb-btn-primary"
              onClick={actions.onContinueInNewChat}
            >
              요약 후 새 세션 이어가기
            </button>
          </div>
        ) : (
          <form
            className="vb-search-bar"
            onSubmit={(e) => {
              e.preventDefault();
              actions.onSendPrompt(inputText);
            }}
          >
            <input
              type="text"
              className="vb-search-input"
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
              placeholder={
                basePool
                  ? `${activeResult ? activeResult.id : `기본 후보군 v${basePool.version}`} 안에서 추가 조건 검색 (예: 전자과, 컴공과 / SCIE 4편 이상)...`
                  : "자연어로 채용 조건을 검색하세요 (예: 전자과, 컴공과 교수 / 최근 3년 SCIE 3편 이상)..."
              }
            />
            <button
              type="button"
              className="vb-btn-outline"
              onClick={() =>
                actions.onDocumentUpload("2026_상반기_AI학부_전임교원_채용공고.pdf")
              }
            >
              공고 PDF 업로드
            </button>
            <button
              type="submit"
              className="vb-btn-primary"
              disabled={!inputText.trim()}
            >
              검색
            </button>
          </form>
        )}

        {/* Scope & Active Criteria Filter Strip */}
        <div className="vb-filter-strip">
          <div className="vb-filter-left">
            <span className="vb-filter-label">결과 이력</span>
            {!basePool ? (
              <span className="vb-chip active">전체 DB ({MOCK_PROFESSORS.length})</span>
            ) : (
              <>
                <button
                  type="button"
                  className={`vb-chip ${!activeResultId ? "active" : ""}`}
                  onClick={actions.onResetToBasePool}
                >
                  기본 후보군 v{basePool.version} ({basePool.totalCount})
                </button>
                {results.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    className={`vb-chip ${activeResultId === r.id ? "active" : ""}`}
                    onClick={() => actions.onSelectResultId(r.id)}
                  >
                    {r.id} · {r.label} ({r.rows.length})
                  </button>
                ))}
                {activeResultId && (
                  <button
                    type="button"
                    className="vb-btn-ghost"
                    onClick={actions.onResetToBasePool}
                  >
                    ↩ 기본 후보군으로
                  </button>
                )}
              </>
            )}
          </div>

          <div className="vb-filter-right">
            {activeMandatory.map((c) => (
              <span key={c.id} className="vb-cond-tag">
                필수: {c.label}
              </span>
            ))}
            <button
              type="button"
              className="vb-btn-ghost"
              onClick={() => setShowLog((v) => !v)}
            >
              {showLog ? "질의 로그 닫기" : `질의 로그 (${messages.length})`}
            </button>
          </div>
        </div>
      </header>

      {/* Pending Criteria Confirmation Banner (appears only when reviewing/editing criteria) */}
      {pendingCriteriaMsg && (
        <div className="vb-criteria-banner">
          <CriteriaCard
            criteria={pendingCriteriaMsg.criteriaDraft}
            hasExistingPool={Boolean(basePool)}
            onConfirm={(confirmed) =>
              actions.onConfirmCriteria(pendingCriteriaMsg.id, confirmed)
            }
            onOpenDocCompare={uploadedDoc ? () => setRightMode("doc") : null}
          />
        </div>
      )}

      {/* Latest AI/DB Response Summary Bar */}
      {latestAssistantMsg && !pendingCriteriaMsg && (
        <div className="vb-response-strip">
          <span className={`vb-src-pill ${latestAssistantMsg.source}`}>
            {latestAssistantMsg.source === "db"
              ? "DB 검색"
              : latestAssistantMsg.source === "doc"
                ? "업로드 문서"
                : "AI 일반 답변"}
          </span>
          <span className="vb-response-text">{latestAssistantMsg.text}</span>
        </div>
      )}

      {/* Main Directory Grid: Wide Table + Right Dossier */}
      <div className="vb-body">
        <div className="vb-table-col">
          <div className="vb-table-head-row">
            <strong>
              {activeResult
                ? `${activeResult.id} · ${activeResult.label}`
                : basePool
                  ? `기본 후보군 v${basePool.version}`
                  : "전체 교수 DB"}
            </strong>
            <span>총 {displayedRows.length}명</span>
          </div>

          <div className="vb-table-scroll">
            <table className="vb-table">
              <thead>
                <tr>
                  <th>교수</th>
                  <th>소속 · 학과</th>
                  <th>직급</th>
                  <th>연구 분야</th>
                  <th>3년 SCIE</th>
                  <th>주저자</th>
                  <th>박사</th>
                </tr>
              </thead>
              <tbody>
                {displayedRows.map((p) => (
                  <tr
                    key={p.id}
                    className={selectedProf?.id === p.id ? "selected" : ""}
                    onClick={() => {
                      actions.onSelectProfId(p.id);
                      setRightMode("profile");
                    }}
                  >
                    <td>
                      <div className="vb-prof-name">{p.name}</div>
                      <div className="vb-prof-id">{p.id}</div>
                    </td>
                    <td>
                      <div>{p.affiliation}</div>
                      <div className="vb-sub-txt">{p.department}</div>
                    </td>
                    <td>{p.rank}</td>
                    <td>
                      <div className="vb-tags">
                        {p.researchAreas.map((a) => (
                          <span key={a} className="vb-tag">
                            {a}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="vb-num">{p.recent3yScieCount}편</td>
                    <td className="vb-num">{p.firstAuthorCount}편</td>
                    <td className="vb-num">{p.phdYear}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {showLog && (
            <div className="vb-log-drawer">
              <div className="vb-log-title">대화 · 질의 이력</div>
              {messages.length === 0 ? (
                <div className="vb-sub-txt">아직 질의 기록이 없습니다.</div>
              ) : (
                messages.map((m) => (
                  <div key={m.id} className="vb-log-item">
                    <strong>{m.role === "user" ? "질의" : "응답"}</strong>
                    <span>{m.text}</span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* Right Dossier / Doc Excerpt Panel */}
        <aside className="vb-dossier">
          <div className="vb-dossier-tabs">
            <button
              type="button"
              className={rightMode === "profile" ? "active" : ""}
              onClick={() => setRightMode("profile")}
            >
              교수 근거 상세
            </button>
            {uploadedDoc && (
              <button
                type="button"
                className={rightMode === "doc" ? "active" : ""}
                onClick={() => setRightMode("doc")}
              >
                공고 원문 ({uploadedDoc.excerpts.length})
              </button>
            )}
          </div>

          <div className="vb-dossier-body">
            {rightMode === "doc" && uploadedDoc ? (
              <div className="vb-doc-list">
                <div className="vb-doc-name">{uploadedDoc.fileName}</div>
                {uploadedDoc.excerpts.map((ex) => (
                  <div key={ex.id} className="vb-excerpt">
                    <div className="vb-excerpt-pg">{ex.page}</div>
                    <p>“{ex.text}”</p>
                    <div className="vb-excerpt-map">→ {ex.mappedCriterion}</div>
                  </div>
                ))}
              </div>
            ) : selectedProf ? (
              <>
                <div className="vb-dossier-head">
                  <h2>
                    {selectedProf.name} <span>{selectedProf.id}</span>
                  </h2>
                  <p>
                    {selectedProf.affiliation} · {selectedProf.department} ({selectedProf.rank})
                  </p>
                </div>

                <div className="vb-dossier-sec">
                  <h3>충족 조건 및 확인 불가</h3>
                  <div className="vb-tags">
                    {selectedProf.matchedCriteria.map((c) => (
                      <span key={c} className="vb-tag ok">
                        ✓ {c}
                      </span>
                    ))}
                  </div>
                  {selectedProf.unverifiedCriteria.length > 0 && (
                    <div className="vb-unverified">
                      확인 불가: {selectedProf.unverifiedCriteria.join(", ")}
                    </div>
                  )}
                </div>

                <div className="vb-dossier-sec">
                  <h3>DB 근거 논문 ({selectedProf.papers.length}편)</h3>
                  <div className="vb-paper-list">
                    {selectedProf.papers.map((pap) => (
                      <div key={pap.id} className="vb-paper">
                        <div className="vb-paper-title">{pap.title}</div>
                        <div className="vb-paper-meta">
                          {pap.id} · {pap.journal} · {pap.year} · {pap.role}
                        </div>
                        <div className="vb-sub-txt">저자: {pap.coAuthors.join(", ")}</div>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            ) : (
              <div className="vb-sub-txt">좌측 표에서 교수를 선택하세요.</div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
