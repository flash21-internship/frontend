import { useEffect, useMemo, useState } from "react";
import { MOCK_PROFESSORS, TOTAL_DB_PAPERS } from "../data/mockData.js";

export default function CandidateWorkspace({
  activeConv,
  displayedRows,
  totalInScope,
  viewMode,
  onChangeViewMode,
  selectedProfId,
  onSelectProfId,
  onSelectResultId,
  onResetToBasePool,
  shortlistIds,
  onToggleShortlist,
  shortlistOnly,
  onToggleShortlistOnly,
  sortBy,
  onChangeSortBy,
}) {
  const { basePool, results, activeResultId, uploadedDoc } = activeConv;

  const [browseAllDb, setBrowseAllDb] = useState(false);
  const [tableQuery, setTableQuery] = useState("");
  const [pageSize, setPageSize] = useState(10);
  const [currentPage, setCurrentPage] = useState(1);

  const activeResult = activeResultId
    ? results.find((r) => r.id === activeResultId) || null
    : null;

  // Reset to page 1 when scope, filter, sort, search, or pageSize changes
  useEffect(() => {
    setCurrentPage(1);
  }, [
    basePool?.version,
    activeResultId,
    shortlistOnly,
    sortBy,
    tableQuery,
    pageSize,
    displayedRows.length,
  ]);

  const filteredRows = useMemo(() => {
    const q = tableQuery.trim().toLowerCase();
    if (!q) return displayedRows;
    return displayedRows.filter((p) => {
      const hay = `${p.name} ${p.id} ${p.affiliation} ${p.department} ${p.rank} ${p.researchAreas.join(" ")}`.toLowerCase();
      return hay.includes(q);
    });
  }, [displayedRows, tableQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const startIdx = (safePage - 1) * pageSize;
  const pageRows = filteredRows.slice(startIdx, startIdx + pageSize);

  // Page number window (up to 5 buttons centered on safePage)
  const pageNumbers = useMemo(() => {
    const maxButtons = 5;
    let start = Math.max(1, safePage - 2);
    let end = Math.min(totalPages, start + maxButtons - 1);
    start = Math.max(1, end - maxButtons + 1);
    const nums = [];
    for (let i = start; i <= end; i += 1) nums.push(i);
    return nums;
  }, [safePage, totalPages]);

  let heading = "전체 교수 DB 현황";
  let unverifiedItems = [];

  if (activeResult) {
    const idx = results.findIndex((r) => r.id === activeResult.id) + 1;
    heading = `추가 검색 ${idx} (${activeResult.id}) · ${activeResult.label}`;
    unverifiedItems = activeResult.unverifiedItems || [];
  } else if (basePool) {
    heading = `1차 기본 후보 (버전 ${basePool.version})`;
    unverifiedItems = basePool.unverifiedItems || [];
  } else if (browseAllDb) {
    heading = "전체 교수 DB 목록";
  }

  // 동명이인 판별은 현재 페이지가 아닌 전체 필터 결과 기준
  const nameCounts = useMemo(() => {
    const counts = {};
    for (const p of filteredRows) {
      counts[p.name] = (counts[p.name] || 0) + 1;
    }
    return counts;
  }, [filteredRows]);

  const avgScie =
    filteredRows.length > 0
      ? (
          filteredRows.reduce((sum, p) => sum + p.recent3yScieCount, 0) /
          filteredRows.length
        ).toFixed(1)
      : "0.0";

  const currentIdx = selectedProfId
    ? filteredRows.findIndex((p) => p.id === selectedProfId)
    : -1;

  const inspectedProf =
    currentIdx >= 0
      ? filteredRows[currentIdx]
      : selectedProfId
        ? MOCK_PROFESSORS.find((p) => p.id === selectedProfId) || null
        : null;

  function stepCandidate(delta) {
    if (filteredRows.length <= 1 || currentIdx < 0) return;
    const nextIdx = (currentIdx + delta + filteredRows.length) % filteredRows.length;
    onSelectProfId(filteredRows[nextIdx].id);
    setCurrentPage(Math.floor(nextIdx / pageSize) + 1);
  }

  const showTable = Boolean(basePool) || browseAllDb;

  return (
    <section className="roster-section" aria-label="3단계 후보 교수 검토 및 근거 확인">
      <div className="sr-only" aria-live="polite">
        {heading}, 총 {filteredRows.length}명
        {showTable ? `, ${safePage}페이지 표시 중` : ""}
        {shortlistOnly ? ", 관심 후보만 보기 적용됨" : ""}
      </div>

      <div className="roster-top">
        <div>
          <div className="roster-title-row">
            <h2 className="roster-title">{heading}</h2>
            <span className="roster-count">총 {filteredRows.length}명</span>
          </div>
          <div className="roster-summary">
            평균 최근 3년 SCIE {avgScie}편 · 관심 후보 {shortlistIds.length}명
            {!basePool && ` · 전체 DB ${totalInScope}명 기준`}
          </div>
        </div>

        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          {!basePool && browseAllDb && viewMode === "table" && (
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setBrowseAllDb(false)}
            >
              목록 접기
            </button>
          )}
          {uploadedDoc && (
            <>
              <button
                type="button"
                className={`history-tab ${viewMode === "table" ? "active" : ""}`}
                onClick={() => onChangeViewMode("table")}
              >
                후보 교수 목록
              </button>
              <button
                type="button"
                className={`history-tab ${viewMode === "doc" ? "active" : ""}`}
                onClick={() => onChangeViewMode("doc")}
              >
                공고 원문 비교 ({uploadedDoc.excerpts.length})
              </button>
            </>
          )}
        </div>
      </div>

      {viewMode === "doc" && uploadedDoc ? (
        <div className="doc-compare-body">
          <div style={{ fontSize: "0.88rem", color: "#464C53" }}>
            <strong style={{ fontWeight: 700 }}>업로드 공고문:</strong> {uploadedDoc.fileName} —
            공고 원문 문구와 추출된 채용 조건을 나란히 대조할 수 있습니다.
          </div>
          {uploadedDoc.excerpts.map((ex) => (
            <div key={ex.id} className="doc-row">
              <div>
                <div className="doc-page">{ex.page}</div>
                <p className="doc-quote">“{ex.text}”</p>
              </div>
              <div className="doc-mapped">→ {ex.mappedCriterion}</div>
            </div>
          ))}
        </div>
      ) : !showTable ? (
        /* 1단계(조건 확정 전): 120명을 쭉 늘어놓지 않고 DB 현황 요약만 표시 */
        <div className="db-standby-card">
          <div className="db-standby-stats">
            <span className="db-stat-pill">
              등록 교수<strong>{MOCK_PROFESSORS.length}명</strong>
            </span>
            <span className="db-stat-pill">
              연결 근거 논문<strong>{TOTAL_DB_PAPERS}편</strong>
            </span>
            <span className="db-stat-pill">
              소속 기관<strong>10개 대학 · 5개 학과</strong>
            </span>
          </div>
          <p className="db-standby-desc">
            위 1단계에서 채용 조건을 입력하거나 공고문을 올려 조건을 확정하면 해당하는 후보 목록이
            페이지 단위로 표시됩니다.
          </p>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => setBrowseAllDb(true)}
          >
            전체 교수 DB 둘러보기 ({MOCK_PROFESSORS.length}명)
          </button>
        </div>
      ) : (
        <>
          <div className="roster-toolbar">
            <div className="history-tabs">
              {basePool ? (
                <>
                  <button
                    type="button"
                    className={`history-tab ${!activeResultId ? "active" : ""}`}
                    onClick={onResetToBasePool}
                  >
                    1차 기본 후보 ({basePool.totalCount}명)
                  </button>

                  {results.map((r, i) => (
                    <button
                      key={r.id}
                      type="button"
                      className={`history-tab ${activeResultId === r.id ? "active" : ""}`}
                      onClick={() => onSelectResultId(r.id)}
                    >
                      추가 검색 {i + 1} · {r.label} ({r.rows.length}명)
                    </button>
                  ))}

                  {activeResultId && (
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={onResetToBasePool}
                    >
                      ↩ 1차 기본 후보로 돌아가기
                    </button>
                  )}
                </>
              ) : (
                <span style={{ fontSize: "0.82rem", color: "#58616A" }}>
                  전체 교수 DB ({MOCK_PROFESSORS.length}명) · 페이지 단위 조회
                </span>
              )}
            </div>

            <div className="roster-controls">
              <input
                type="search"
                className="table-search-input"
                value={tableQuery}
                onChange={(e) => setTableQuery(e.target.value)}
                aria-label="결과 내 빠른 찾기"
                placeholder="결과 내 이름·대학·학과 찾기"
              />

              <button
                type="button"
                className={`shortlist-toggle ${shortlistOnly ? "active" : ""}`}
                aria-pressed={shortlistOnly}
                onClick={onToggleShortlistOnly}
              >
                ★ 관심 후보 ({shortlistIds.length}명)
              </button>

              <select
                className="sort-select"
                value={sortBy}
                onChange={(e) => onChangeSortBy(e.target.value)}
                aria-label="후보 정렬 기준"
              >
                <option value="scie">최근 3년 논문 많은 순</option>
                <option value="firstAuthor">주저자 논문 많은 순</option>
                <option value="phdYear">최근 박사 취득 순</option>
                <option value="name">이름 가나다순</option>
              </select>

              <select
                className="sort-select"
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}
                aria-label="페이지당 표시 인원"
              >
                <option value={10}>10명씩 보기</option>
                <option value={20}>20명씩 보기</option>
                <option value={50}>50명씩 보기</option>
              </select>
            </div>
          </div>

          {unverifiedItems.length > 0 && (
            <div className="unverified-strip">
              <strong style={{ fontWeight: 700 }}>DB에서 확인할 수 없는 항목:</strong>{" "}
              {unverifiedItems.join(", ")} (자동 검색에서 제외되었으므로 서류·면접 심사 시 별도로
              확인해 주세요.)
            </div>
          )}

          {filteredRows.length === 0 ? (
            <div className="empty-roster">
              <div>
                {tableQuery.trim()
                  ? `'${tableQuery}'에 해당하는 후보가 현재 목록에 없습니다.`
                  : shortlistOnly
                    ? "관심 후보로 담은 교수가 아직 없습니다."
                    : "선택한 조건을 모두 만족하는 후보가 0명입니다."}
              </div>
              {tableQuery.trim() ? (
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setTableQuery("")}
                >
                  검색어 지우기
                </button>
              ) : shortlistOnly ? (
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={onToggleShortlistOnly}
                >
                  전체 후보 다시 보기
                </button>
              ) : (
                basePool && (
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={onResetToBasePool}
                  >
                    ↩ 1차 기본 후보로 돌아가기
                  </button>
                )
              )}
            </div>
          ) : (
            <>
              <div className="table-scroll">
                <table className="portal-table">
                  <caption className="sr-only">교수 채용 후보 목록</caption>
                  <thead>
                    <tr>
                      <th scope="col">관심 표시</th>
                      <th scope="col">성명 (식별번호)</th>
                      <th scope="col">소속 대학 · 학과</th>
                      <th scope="col">직급</th>
                      <th scope="col">주요 연구 분야</th>
                      <th scope="col">최근 3년 SCIE</th>
                      <th scope="col">근거 확인</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pageRows.map((prof) => {
                      const isStarred = shortlistIds.includes(prof.id);
                      const isHomonym = nameCounts[prof.name] > 1;
                      return (
                        <tr
                          key={prof.id}
                          className={inspectedProf?.id === prof.id ? "selected" : ""}
                          onClick={() => onSelectProfId(prof.id)}
                        >
                          <td>
                            <button
                              type="button"
                              className={`star-btn ${isStarred ? "starred" : ""}`}
                              aria-pressed={isStarred}
                              onClick={(e) => {
                                e.stopPropagation();
                                onToggleShortlist(prof.id);
                              }}
                            >
                              {isStarred ? "★ 담김" : "☆ 담기"}
                            </button>
                          </td>
                          <td>
                            <div className="name-wrap">
                              <span className="name-top">
                                <span className="prof-name">{prof.name}</span>
                                {isHomonym && <span className="homonym-badge">동명이인</span>}
                              </span>
                              <span className="prof-id-sub">{prof.id}</span>
                            </div>
                          </td>
                          <td>
                            <div style={{ fontWeight: 700 }}>{prof.affiliation}</div>
                            <div style={{ fontSize: "0.78rem", color: "#58616A" }}>
                              {prof.department}
                            </div>
                          </td>
                          <td style={{ whiteSpace: "nowrap" }}>{prof.rank}</td>
                          <td>{prof.researchAreas.join(" · ")}</td>
                          <td style={{ whiteSpace: "nowrap" }}>
                            <strong style={{ fontWeight: 700 }}>{prof.recent3yScieCount}편</strong>
                            <div style={{ fontSize: "0.765rem", color: "#58616A" }}>
                              주저자 {prof.firstAuthorCount}편
                            </div>
                          </td>
                          <td>
                            <button
                              type="button"
                              className="btn-evidence"
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelectProfId(prof.id);
                              }}
                            >
                              근거 논문 {prof.papers.length}편 보기
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* KRDS 공식 페이지네이션 */}
              <nav className="krds-pagination" aria-label="후보 목록 페이지 이동">
                <span className="page-info">
                  총 {filteredRows.length}명 중 {startIdx + 1}–
                  {Math.min(startIdx + pageSize, filteredRows.length)}번째 표시 ({safePage} /{" "}
                  {totalPages} 페이지)
                </span>

                <div className="page-btn-group">
                  <button
                    type="button"
                    className="page-btn"
                    disabled={safePage === 1}
                    onClick={() => setCurrentPage(1)}
                  >
                    처음
                  </button>
                  <button
                    type="button"
                    className="page-btn"
                    disabled={safePage === 1}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  >
                    이전
                  </button>

                  {pageNumbers.map((num) => (
                    <button
                      key={num}
                      type="button"
                      className={`page-btn ${num === safePage ? "active" : ""}`}
                      aria-current={num === safePage ? "page" : undefined}
                      onClick={() => setCurrentPage(num)}
                    >
                      {num}
                    </button>
                  ))}

                  <button
                    type="button"
                    className="page-btn"
                    disabled={safePage === totalPages}
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  >
                    다음
                  </button>
                  <button
                    type="button"
                    className="page-btn"
                    disabled={safePage === totalPages}
                    onClick={() => setCurrentPage(totalPages)}
                  >
                    끝
                  </button>
                </div>
              </nav>
            </>
          )}
        </>
      )}

      {inspectedProf && viewMode === "table" && (
        <div
          className="dossier-overlay"
          role="dialog"
          aria-modal="true"
          aria-label={`${inspectedProf.name} 교수 심사 근거 상세`}
          onClick={(e) => {
            if (e.target === e.currentTarget) onSelectProfId(null);
          }}
        >
          <aside className="dossier-panel">
            <div className="dossier-nav">
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={filteredRows.length <= 1 || currentIdx < 0}
                  onClick={() => stepCandidate(-1)}
                >
                  ← 이전 후보
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={filteredRows.length <= 1 || currentIdx < 0}
                  onClick={() => stepCandidate(1)}
                >
                  다음 후보 →
                </button>
                {currentIdx >= 0 && (
                  <span style={{ fontSize: "0.78rem", color: "#58616A", fontWeight: 700 }}>
                    {currentIdx + 1} / {filteredRows.length}
                  </span>
                )}
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <button
                  type="button"
                  className={`star-btn ${
                    shortlistIds.includes(inspectedProf.id) ? "starred" : ""
                  }`}
                  onClick={() => onToggleShortlist(inspectedProf.id)}
                >
                  {shortlistIds.includes(inspectedProf.id) ? "★ 관심 담김" : "☆ 관심 담기"}
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => onSelectProfId(null)}
                >
                  닫기
                </button>
              </div>
            </div>

            <div className="dossier-head">
              <h2 className="dossier-title">
                <span>{inspectedProf.name} 교수 심사 근거 상세</span>
                <span style={{ fontSize: "0.82rem", fontWeight: 700, color: "#58616A" }}>
                  ({inspectedProf.id})
                </span>
              </h2>
              <p className="dossier-sub">
                {inspectedProf.affiliation} · {inspectedProf.department} · {inspectedProf.rank}
              </p>
            </div>

            <div className="dossier-body">
              <div className="info-grid">
                <div className="info-cell">
                  <span className="info-label">최근 3년 SCIE</span>
                  <span className="info-val">{inspectedProf.recent3yScieCount}편</span>
                </div>
                <div className="info-cell">
                  <span className="info-label">주저자 논문</span>
                  <span className="info-val">{inspectedProf.firstAuthorCount}편</span>
                </div>
                <div className="info-cell">
                  <span className="info-label">박사 취득</span>
                  <span className="info-val">{inspectedProf.phdYear}년</span>
                </div>
              </div>

              <div>
                <h3 className="dossier-sec-title">채용 조건 확인 결과</h3>
                <div style={{ display: "flex", flexDirection: "column", gap: "6px", fontSize: "0.88rem" }}>
                  {inspectedProf.matchedCriteria.map((c) => (
                    <div key={c} style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                      <span style={{ color: "#0F766E", fontWeight: 700 }}>✓</span>
                      <span>{c} (DB 확인됨)</span>
                    </div>
                  ))}
                </div>
                {inspectedProf.unverifiedCriteria.length > 0 && (
                  <div
                    style={{
                      marginTop: "10px",
                      padding: "10px 12px",
                      borderRadius: "6px",
                      background: "#FFFBEB",
                      border: "1px solid #FCD34D",
                      fontSize: "0.82rem",
                      color: "#8A5300",
                    }}
                  >
                    <strong style={{ fontWeight: 700 }}>DB 확인 불가 (별도 확인 필요):</strong>{" "}
                    {inspectedProf.unverifiedCriteria.join(", ")}
                  </div>
                )}
              </div>

              <div>
                <h3 className="dossier-sec-title">
                  DB 공식 연결 근거 논문 ({inspectedProf.papers.length}편)
                </h3>
                <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                  {inspectedProf.papers.map((paper) => (
                    <div key={paper.id} className="paper-card">
                      <div className="paper-title">{paper.title}</div>
                      <div className="paper-meta">
                        원문 번호: {paper.id} · {paper.journal} · {paper.year}년 · 역할:{" "}
                        {paper.role}
                      </div>
                      <div style={{ fontSize: "0.765rem", color: "#58616A" }}>
                        저자 목록: {paper.coAuthors.join(", ")}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </aside>
        </div>
      )}
    </section>
  );
}
