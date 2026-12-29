import { useState } from "react";
import CriteriaCard from "../components/CriteriaCard.jsx";
import { MAX_CONTEXT_TOKENS, MOCK_PROFESSORS } from "../data/mockData.js";

/**
 * 시안 C: 3단 리서치 데스크 (3-Column Triage Desk)
 * - Col 1 (220px): 세션, 업로드 공고, 후보군/R1/R2 이력, 고정 조건 체크리스트
 * - Col 2 (flex 1): 질의 스트림 + 후보 테이블 (중앙 작업 영역)
 * - Col 3 (340px): 상시 고정 근거 논문 / 공고 원문 인스펙터
 */
export default function VariantC({ state, actions }) {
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

  const [inspectorTab, setInspectorTab] = useState("evidence"); // 'evidence' | 'doc'
  const { basePool, results, activeResultId, uploadedDoc, messages } = activeConv;

  const displayedRows = activeResult
    ? activeResult.rows
    : basePool
      ? basePool.rows
      : MOCK_PROFESSORS;

  const selectedProf =
    displayedRows.find((p) => p.id === selectedProfId) || displayedRows[0] || null;

  const activeMandatory =
    basePool?.criteria?.mandatory?.filter((m) => m.enabled) || [];

  return (
    <div className="vc-shell">
      {/* Col 1: Navigation, Pools & Criteria */}
      <aside className="vc-col-nav">
        <div className="vc-nav-head">
          <span className="vc-logo">교수 채용 리서치</span>
          <button type="button" className="vc-btn-sm" onClick={actions.onNewChat}>
            + 새 세션
          </button>
        </div>

        <div className="vc-nav-scroll">
          <div className="vc-sec">
            <div className="vc-sec-title">세션</div>
            {conversations.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`vc-nav-item ${c.id === activeConv.id ? "active" : ""}`}
                onClick={() => actions.onSelectConv(c.id)}
              >
                <span className="vc-ellipsis">{c.title}</span>
              </button>
            ))}
          </div>

          <div className="vc-sec">
            <div className="vc-sec-title">후보군 · 검색 이력</div>
            {!basePool ? (
              <div className="vc-muted">조건 확정 전 (전체 DB {MOCK_PROFESSORS.length}명)</div>
            ) : (
              <>
                <button
                  type="button"
                  className={`vc-nav-item ${!activeResultId ? "active" : ""}`}
                  onClick={actions.onResetToBasePool}
                >
                  <span>기본 후보군 v{basePool.version}</span>
                  <span className="vc-num">{basePool.totalCount}</span>
                </button>
                {results.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    className={`vc-nav-item ${activeResultId === r.id ? "active" : ""}`}
                    onClick={() => actions.onSelectResultId(r.id)}
                  >
                    <span className="vc-ellipsis">
                      {r.id} · {r.label}
                    </span>
                    <span className="vc-num">{r.rows.length}</span>
                  </button>
                ))}
                {activeResultId && (
                  <button
                    type="button"
                    className="vc-reset-btn"
                    onClick={actions.onResetToBasePool}
                  >
                    ↩ 기본 후보군 복귀
                  </button>
                )}
              </>
            )}
          </div>

          <div className="vc-sec">
            <div className="vc-sec-title">적용 조건</div>
            {activeMandatory.length === 0 ? (
              <div className="vc-muted">확정된 필수 조건 없음</div>
            ) : (
              <ul className="vc-cond-list">
                {activeMandatory.map((c) => (
                  <li key={c.id}>{c.label}</li>
                ))}
              </ul>
            )}
          </div>

          {uploadedDoc && (
            <div className="vc-sec">
              <div className="vc-sec-title">업로드 문서</div>
              <button
                type="button"
                className="vc-doc-pill"
                onClick={() => setInspectorTab("doc")}
              >
                {uploadedDoc.fileName}
              </button>
            </div>
          )}
        </div>

        <div className="vc-nav-foot">
          <div className="vc-ctx-row">
            <span>컨텍스트 {Math.round(contextRatio * 100)}%</span>
            {!isContextLocked && (
              <button
                type="button"
                className="vc-link-btn"
                onClick={actions.onSimulateContextFull}
              >
                한도 테스트
              </button>
            )}
          </div>
          <div className="vc-muted">
            {systemStatus.live ? "API 연결됨" : "Mock 모드"} · 16K
          </div>
        </div>
      </aside>

      {/* Col 2: Center Workspace (Candidate List + Conversation) */}
      <main className="vc-col-center">
        <div className="vc-center-top">
          <div>
            <strong>
              {activeResult
                ? `${activeResult.id} · ${activeResult.label}`
                : basePool
                  ? `기본 후보군 v${basePool.version}`
                  : "전체 DB 후보군"}
            </strong>
            <span className="vc-muted" style={{ marginLeft: "8px" }}>
              {displayedRows.length}명
            </span>
          </div>
          <button
            type="button"
            className="vc-btn-sm"
            onClick={() => {
              actions.onDocumentUpload("2026_상반기_AI학부_전임교원_채용공고.pdf");
              setInspectorTab("doc");
            }}
          >
            + 공고 PDF 업로드
          </button>
        </div>

        {/* Compact Candidate Table on Top Half */}
        <div className="vc-table-box">
          <table className="vc-table">
            <thead>
              <tr>
                <th>교수</th>
                <th>소속 / 학과</th>
                <th>직급</th>
                <th>연구 분야</th>
                <th>SCIE</th>
              </tr>
            </thead>
            <tbody>
              {displayedRows.map((p) => (
                <tr
                  key={p.id}
                  className={selectedProf?.id === p.id ? "selected" : ""}
                  onClick={() => {
                    actions.onSelectProfId(p.id);
                    setInspectorTab("evidence");
                  }}
                >
                  <td>
                    <strong>{p.name}</strong> <span className="vc-id">{p.id}</span>
                  </td>
                  <td>
                    {p.affiliation} · {p.department}
                  </td>
                  <td>{p.rank}</td>
                  <td>{p.researchAreas.join(", ")}</td>
                  <td className="vc-num">{p.recent3yScieCount}편</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Conversation & Criteria Stream on Bottom Half */}
        <div className="vc-chat-box">
          <div className="vc-chat-scroll">
            {messages.length === 0 ? (
              <div className="vc-empty-prompt">
                <span>자연어로 조건을 입력하거나 공고를 업로드해 검색을 시작하세요.</span>
                <div className="vc-quick-row">
                  <button
                    type="button"
                    className="vc-chip-btn"
                    onClick={() => actions.onSendPrompt("전자과, 컴공과 교수 채용 조건 검색해줘")}
                  >
                    전자과, 컴공과 조건 검색
                  </button>
                  <button
                    type="button"
                    className="vc-chip-btn"
                    onClick={() =>
                      actions.onSendPrompt("최근 3년 SCIE 2편 이상, AI 박사 교수 찾아줘")
                    }
                  >
                    최근 3년 SCIE 2편 이상
                  </button>
                </div>
              </div>
            ) : (
              messages.map((m) => (
                <div key={m.id} className={`vc-msg ${m.role}`}>
                  <div className="vc-msg-meta">
                    <span>
                      {m.role === "user"
                        ? "질의"
                        : m.source === "db"
                          ? "● DB 검색"
                          : m.source === "doc"
                            ? "● 업로드 문서"
                            : "● AI 일반 답변"}
                    </span>
                    <span>{m.time}</span>
                  </div>
                  <p className="vc-msg-text">{m.text}</p>
                  {m.criteriaDraft && (
                    <CriteriaCard
                      criteria={m.criteriaDraft}
                      hasExistingPool={Boolean(basePool)}
                      onConfirm={(confirmed) => actions.onConfirmCriteria(m.id, confirmed)}
                      onOpenDocCompare={uploadedDoc ? () => setInspectorTab("doc") : null}
                    />
                  )}
                </div>
              ))
            )}
          </div>

          {isContextLocked ? (
            <div className="vc-lock-bar">
              <span>16K 컨텍스트 한도 도달 ({activeConv.contextTokens.toLocaleString()}/{MAX_CONTEXT_TOKENS.toLocaleString()})</span>
              <button
                type="button"
                className="vc-btn-primary"
                onClick={actions.onContinueInNewChat}
              >
                요약 후 새 세션 이어가기
              </button>
            </div>
          ) : (
            <form
              className="vc-composer"
              onSubmit={(e) => {
                e.preventDefault();
                actions.onSendPrompt(inputText);
              }}
            >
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
                placeholder="조건 입력 또는 후속 질의 (예: 전자과, 컴공과 / SCIE 4편 이상)..."
              />
              <button type="submit" className="vc-btn-primary" disabled={!inputText.trim()}>
                실행
              </button>
            </form>
          )}
        </div>
      </main>

      {/* Col 3: Permanent Evidence & Doc Inspector */}
      <aside className="vc-col-inspector">
        <div className="vc-insp-tabs">
          <button
            type="button"
            className={inspectorTab === "evidence" ? "active" : ""}
            onClick={() => setInspectorTab("evidence")}
          >
            근거 논문
          </button>
          <button
            type="button"
            className={inspectorTab === "doc" ? "active" : ""}
            onClick={() => setInspectorTab("doc")}
            disabled={!uploadedDoc}
          >
            공고 원문 대조
          </button>
        </div>

        <div className="vc-insp-body">
          {inspectorTab === "doc" && uploadedDoc ? (
            <div className="vc-doc-excerpts">
              <div className="vc-insp-title">{uploadedDoc.fileName}</div>
              {uploadedDoc.excerpts.map((ex) => (
                <div key={ex.id} className="vc-excerpt-card">
                  <div className="vc-excerpt-pg">{ex.page}</div>
                  <p>“{ex.text}”</p>
                  <div className="vc-excerpt-map">{ex.mappedCriterion}</div>
                </div>
              ))}
            </div>
          ) : selectedProf ? (
            <>
              <div className="vc-insp-title">
                {selectedProf.name} ({selectedProf.id})
              </div>
              <div className="vc-muted" style={{ marginBottom: "12px" }}>
                {selectedProf.affiliation} · {selectedProf.department} · {selectedProf.rank}
              </div>

              <div className="vc-sec-title">조건 충족 / 확인 불가</div>
              <div className="vc-tag-wrap">
                {selectedProf.matchedCriteria.map((c) => (
                  <span key={c} className="vc-ok-tag">
                    ✓ {c}
                  </span>
                ))}
              </div>
              {selectedProf.unverifiedCriteria.length > 0 && (
                <div className="vc-warn-box">
                  확인 불가: {selectedProf.unverifiedCriteria.join(", ")}
                </div>
              )}

              <div className="vc-sec-title" style={{ marginTop: "16px" }}>
                연결 논문 ({selectedProf.papers.length}편)
              </div>
              <div className="vc-papers">
                {selectedProf.papers.map((pap) => (
                  <div key={pap.id} className="vc-paper-card">
                    <div className="vc-paper-t">{pap.title}</div>
                    <div className="vc-paper-m">
                      {pap.id} · {pap.journal} ({pap.year}) · {pap.role}
                    </div>
                    <div className="vc-muted">저자: {pap.coAuthors.join(", ")}</div>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="vc-muted">후보를 선택하면 근거가 표시됩니다.</div>
          )}
        </div>
      </aside>
    </div>
  );
}
