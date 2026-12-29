import { MOCK_PROFESSORS } from "../data/mockData.js";

export default function CandidateWorkspace({
  activeConv,
  rightTab,
  onChangeRightTab,
  selectedProfId,
  onSelectProfId,
  onSelectResultId,
  onResetToBasePool,
}) {
  const { basePool, results, activeResultId, uploadedDoc } = activeConv;

  const activeResult = activeResultId
    ? results.find((r) => r.id === activeResultId) || null
    : null;

  // 현재 우측 표에 표시할 데이터셋 결정
  let displayedRows = MOCK_PROFESSORS;
  let tableHeading = "전체 교수 DB 미리보기";
  let tableSub = "조건 확정 전 · 가상 DB 5명 인덱싱됨";
  let unverifiedItems = [];

  if (activeResult) {
    displayedRows = activeResult.rows;
    tableHeading = `${activeResult.id} · ${activeResult.label}`;
    tableSub = `검색 범위: ${activeResult.scopeName} · ${displayedRows.length}명`;
    unverifiedItems = activeResult.unverifiedItems || [];
  } else if (basePool) {
    displayedRows = basePool.rows;
    tableHeading = `기본 후보군 v${basePool.version}`;
    tableSub = `필수 조건 고정 · 총 ${displayedRows.length}명`;
    unverifiedItems = basePool.unverifiedItems || [];
  }

  const selectedProf =
    displayedRows.find((p) => p.id === selectedProfId) ||
    (displayedRows.length > 0 ? displayedRows[0] : null);

  return (
    <section className="wb-right" aria-label="후보군 및 근거 워크스페이스">
      <div className="result-tabs-bar">
        <div className="tab-strip">
          {!basePool ? (
            <button
              type="button"
              className={`tab-btn ${rightTab === "table" ? "active" : ""}`}
              onClick={() => onChangeRightTab("table")}
            >
              <span>전체 DB</span>
              <span className="tab-count">{MOCK_PROFESSORS.length}</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                className={`tab-btn ${
                  rightTab === "table" && !activeResultId ? "active" : ""
                }`}
                onClick={() => {
                  onChangeRightTab("table");
                  if (activeResultId) onResetToBasePool();
                }}
              >
                <span>기본 후보군 v{basePool.version}</span>
                <span className="tab-count">{basePool.totalCount}</span>
              </button>

              {results.map((res) => (
                <button
                  key={res.id}
                  type="button"
                  className={`tab-btn ${
                    rightTab === "table" && activeResultId === res.id ? "active" : ""
                  }`}
                  onClick={() => {
                    onChangeRightTab("table");
                    onSelectResultId(res.id);
                  }}
                >
                  <span>
                    {res.id} · {res.label}
                  </span>
                  <span className="tab-count">{res.rows.length}</span>
                </button>
              ))}
            </>
          )}

          {uploadedDoc && (
            <button
              type="button"
              className={`tab-btn ${rightTab === "doc" ? "active" : ""}`}
              onClick={() => onChangeRightTab("doc")}
            >
              <span>공고 원문 대조</span>
            </button>
          )}
        </div>

        {basePool && activeResultId && (
          <button
            type="button"
            className="btn-secondary"
            onClick={() => {
              onChangeRightTab("table");
              onResetToBasePool();
            }}
          >
            ↩ 기본 후보군으로 돌아가기
          </button>
        )}
      </div>

      <div className="right-body">
        {rightTab === "doc" && uploadedDoc ? (
          <div className="doc-view-surface">
            <div className="table-meta" style={{ marginBottom: "4px" }}>
              <span className="table-heading">{uploadedDoc.fileName}</span>
              <span className="table-sub">업로드 문서 원문 ↔ 추출 조건 매핑</span>
            </div>

            {uploadedDoc.excerpts.map((ex) => (
              <div key={ex.id} className="doc-excerpt-row">
                <div>
                  <div className="doc-page">{ex.page}</div>
                  <p className="doc-quote">“{ex.text}”</p>
                </div>
                <div className="doc-mapped">{ex.mappedCriterion}</div>
              </div>
            ))}
          </div>
        ) : (
          <>
            <div className="table-surface">
              <div className="table-toolbar">
                <div className="table-meta">
                  <span className="table-heading">{tableHeading}</span>
                  <span className="table-sub">{tableSub}</span>
                </div>
                <span className="table-sub">
                  행을 클릭하면 하단에 근거 논문이 표시됩니다
                </span>
              </div>

              {unverifiedItems.length > 0 && (
                <div className="unverified-strip">
                  DB 확인 불가 항목: {unverifiedItems.join(", ")} (자동 필터 제외 · 서류/면접 확인 필요)
                </div>
              )}

              <div className="table-scroll">
                {displayedRows.length === 0 ? (
                  <div style={{ padding: "28px 16px", fontSize: "13px", color: "#52524e" }}>
                    조건을 만족하는 후보가 0건입니다. 좌측에서 조건을 완화하거나 상단의{" "}
                    <strong>기본 후보군으로 돌아가기</strong>를 눌러 다시 조회하세요.
                  </div>
                ) : (
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>교수 (ID)</th>
                        <th>소속 / 학과</th>
                        <th>직급</th>
                        <th>주요 연구 분야</th>
                        <th>3년 SCIE</th>
                        <th>박사</th>
                        <th>논문</th>
                      </tr>
                    </thead>
                    <tbody>
                      {displayedRows.map((prof) => (
                        <tr
                          key={prof.id}
                          className={selectedProf?.id === prof.id ? "selected" : ""}
                          onClick={() => onSelectProfId(prof.id)}
                        >
                          <td>
                            <span className="prof-name">{prof.name}</span>
                            <span className="prof-id">{prof.id}</span>
                          </td>
                          <td>
                            <div>{prof.affiliation}</div>
                            <div style={{ fontSize: "11.5px", color: "#84847f" }}>
                              {prof.department}
                            </div>
                          </td>
                          <td>{prof.rank}</td>
                          <td>
                            <div className="tag-row">
                              {prof.researchAreas.map((area) => (
                                <span key={area} className="tag">
                                  {area}
                                </span>
                              ))}
                            </div>
                          </td>
                          <td style={{ fontWeight: 600 }}>
                            {prof.recent3yScieCount}편
                            <div style={{ fontSize: "11px", fontWeight: 400, color: "#84847f" }}>
                              주저자 {prof.firstAuthorCount}
                            </div>
                          </td>
                          <td>{prof.phdYear}</td>
                          <td style={{ fontWeight: 600 }}>{prof.papers.length}건</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>

            {selectedProf && (
              <div className="evidence-pane">
                <div className="evidence-header">
                  <span className="evidence-title">
                    근거 상세 · {selectedProf.name} ({selectedProf.id}) · {selectedProf.affiliation}{" "}
                    {selectedProf.department}
                  </span>
                  <span className="table-sub">
                    DB 연결 논문 {selectedProf.papers.length}편
                  </span>
                </div>

                <div className="evidence-body">
                  <div>
                    <h4 className="evidence-col-title">조건 충족 / 확인 불가</h4>
                    <div className="tag-row" style={{ marginBottom: "8px" }}>
                      {selectedProf.matchedCriteria.map((c) => (
                        <span key={c} className="tag ok">
                          ✓ {c}
                        </span>
                      ))}
                    </div>
                    {selectedProf.unverifiedCriteria.length > 0 && (
                      <div className="pill-cond unverified">
                        확인 불가: {selectedProf.unverifiedCriteria.join(", ")}
                      </div>
                    )}
                  </div>

                  <div>
                    <h4 className="evidence-col-title">근거 논문 원문 목록</h4>
                    <div className="paper-list">
                      {selectedProf.papers.map((paper) => (
                        <div key={paper.id} className="paper-item">
                          <div className="paper-title">{paper.title}</div>
                          <div className="paper-meta">
                            <span>{paper.id}</span>
                            <span>{paper.journal}</span>
                            <span>{paper.year}년</span>
                            <span>{paper.role}</span>
                            <span>저자: {paper.coAuthors.join(", ")}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
