import { useEffect, useMemo, useState } from "react";
import UnverifiableResults from "./UnverifiableResults.jsx";
import { MOCK_PROFESSORS, TOTAL_DB_PAPERS } from "../data/mockData.js";
import {
  collectRuleMap,
  formatEvidenceTypeLabel,
  formatRuleLabel,
  resolveSourceBadge,
} from "../utils/criteriaModel.js";
import { isReadOnlyHistoryEntry } from "../utils/liveHistory.js";

function LiveCandidateWorkspace({
  liveResult,
  liveResults = [],
  liveCandidateVersion = null,
  liveRootResultId = null,
  liveActiveResultId = null,
  liveNextSearchScope = null,
  livePendingSearch = null,
  liveConfirmed,
  selectedId,
  onSelectId,
  shortlistIds,
  onToggleShortlist,
  pageNumber = 1,
  pageSize = 20,
  hasPrevPage = false,
  hasNextPage = false,
  loadingPage = false,
  hasMoreHistory = false,
  loadingMoreHistory = false,
  onPrevPage,
  onNextPage,
  onChangePageSize,
  onSelectResultTab,
  onResetToBasePool,
  onLoadMoreHistory,
  onRunPendingSearch,
  onRunConfirmedSearch,
}) {
  const ruleMap = useMemo(
    () => collectRuleMap(liveResult?.criteria || liveConfirmed),
    [liveResult, liveConfirmed]
  );

  if (!liveResult) {
    return (
      <section className="roster-section" aria-label="3단계 후보 검토 및 근거 확인">
        <div className="roster-top">
          <div>
            <div className="roster-title-row">
              <h2 className="roster-title">3단계 · 검색 결과 및 근거 확인</h2>
            </div>
            <div className="roster-summary">
              {liveConfirmed
                ? `확정 조건 v${liveConfirmed.criteria_version}이 준비되어 있습니다. 아래 버튼으로 검색을 실행해 주세요.`
                : "좌측 AI 챗봇에서 질문을 입력하고 조건 초안을 확정하면 백엔드 API 결과가 표시됩니다."}
            </div>
          </div>
        </div>
        <div className="db-standby-card">
          <p className="db-standby-desc">
            지원서 단위 식별번호(<code>application_id</code>)와 연결 근거 자료는 백엔드 검색
            응답을 그대로 표시하며, 클라이언트에서 적격 여부를 임의로 재계산하지 않습니다.
          </p>
          {liveConfirmed && onRunConfirmedSearch && (
            <button
              type="button"
              className="btn-primary"
              disabled={loadingPage}
              onClick={onRunConfirmedSearch}
            >
              {loadingPage
                ? "검색 실행 중..."
                : `확정 조건 v${liveConfirmed.criteria_version}으로 검색 실행하기`}
            </button>
          )}
        </div>
      </section>
    );
  }

  const rows = liveResult.rows || [];
  const currentIdx = selectedId
    ? rows.findIndex((r) => r.application_id === selectedId)
    : -1;
  const inspectedRow = currentIdx >= 0 ? rows[currentIdx] : null;
  const sourceBadge = resolveSourceBadge(liveResult.source, liveResult.intent);
  const effectiveCandidateVersion =
    liveCandidateVersion ?? liveResult.candidateVersion ?? null;
  const isViewingPastVersion =
    effectiveCandidateVersion != null &&
    liveResult.candidateVersion != null &&
    Number(liveResult.candidateVersion) !== Number(effectiveCandidateVersion);
  const scopeType = liveNextSearchScope?.type || "initial";
  const scopeTargetEntry =
    scopeType === "result" && liveNextSearchScope?.result_id
      ? liveResults.find((r) => r.resultId === liveNextSearchScope.result_id) || null
      : null;
  const nextScopeText =
    scopeType === "result" && liveNextSearchScope?.result_id
      ? `${scopeTargetEntry?.label || "선택 결과"} 결과 내 좁히기`
      : effectiveCandidateVersion != null
        ? `1차 기본 후보군 v${effectiveCandidateVersion}`
        : "첫 검색 대기";
  const canReturnToBase =
    effectiveCandidateVersion != null &&
    liveRootResultId != null &&
    (liveActiveResultId !== liveRootResultId || liveResult.resultId !== liveRootResultId);

  function stepRow(delta) {
    if (rows.length <= 1 || currentIdx < 0) return;
    const nextIdx = (currentIdx + delta + rows.length) % rows.length;
    onSelectId(rows[nextIdx].application_id);
  }

  return (
    <section className="roster-section" aria-label="3단계 후보 검토 및 근거 확인">
      <div className="sr-only" aria-live="polite">
        {liveResult.label}, 조건 충족 {liveResult.totalCount}건, {pageNumber}페이지 표시 중
      </div>

      <div className="roster-top">
        <div>
          <div className="roster-title-row">
            <h2 className="roster-title">
              {liveResult.label} · 확정 조건 v{liveResult.criteriaVersion}
              {liveResult.candidateVersion != null
                ? ` (후보군 v${liveResult.candidateVersion})`
                : ""}
            </h2>
            <span className="roster-count">조건 충족 {liveResult.totalCount}건</span>
            <span className={`live-mode-note ${sourceBadge.cls}`}>
              {sourceBadge.label}
            </span>
            {isViewingPastVersion && (
              <span className="live-mode-note unknown">이전 버전 (열람 전용)</span>
            )}
          </div>
          <div className="roster-summary">
            현재 열린 결과: {liveResult.label} ({rows.length}건 표시) · 다음 검색 기준:{" "}
            <strong>{nextScopeText}</strong> · 관심 표시 {shortlistIds.length}건
          </div>
        </div>

        <div className="roster-controls">
          <select
            className="sort-select"
            value={pageSize}
            disabled={loadingPage}
            onChange={(e) => onChangePageSize?.(Number(e.target.value))}
            aria-label="페이지당 표시 건수"
          >
            <option value={10}>10건씩 보기</option>
            <option value={20}>20건씩 보기</option>
            <option value={50}>50건씩 보기</option>
          </select>
        </div>
      </div>

      {livePendingSearch && onRunPendingSearch && (
        <div className="pending-search-banner" role="status">
          <div>
            <strong>미실행 확정 조건 v{livePendingSearch.criteria_version}이 있습니다</strong>
            <span>
              기존 결과를 유지한 상태입니다. 아래 버튼으로 확정된 검색을 실행할 수 있습니다.
            </span>
          </div>
          <button
            type="button"
            className="btn-primary"
            disabled={loadingPage}
            onClick={() => onRunPendingSearch(livePendingSearch)}
          >
            {loadingPage ? "검색 실행 중..." : "확정 조건 검색 실행"}
          </button>
        </div>
      )}

      <div className="roster-toolbar">
        <div className="history-tabs" role="tablist" aria-label="검색 결과 이력">
          {effectiveCandidateVersion != null && (
            <span className="scope-status-pill" title="현재 확정된 기본 후보군 버전">
              기본 후보군 v{effectiveCandidateVersion}
            </span>
          )}
          {(liveResults.length > 0
            ? liveResults
            : [
                {
                  resultId: liveResult.resultId,
                  label: liveResult.label,
                  totalCount: liveResult.totalCount,
                  candidateVersion: liveResult.candidateVersion,
                  baseResultId: liveResult.baseResultId,
                },
              ]
          ).map((entry) => {
            const isSelected = entry.resultId === liveResult.resultId;
            const isPast = isReadOnlyHistoryEntry(entry, effectiveCandidateVersion);
            const isRoot = liveRootResultId && entry.resultId === liveRootResultId;
            return (
              <button
                key={entry.resultId}
                type="button"
                role="tab"
                aria-selected={isSelected}
                disabled={loadingPage}
                className={`history-tab ${isSelected ? "active" : ""} ${isPast ? "past-version" : ""}`}
                onClick={() => onSelectResultTab?.(entry.resultId)}
                title={
                  isPast
                    ? `이전 기본 후보군 v${entry.candidateVersion} 결과 (열람 전용)`
                    : isRoot
                      ? `기본 후보군 v${entry.candidateVersion} 루트 결과`
                      : undefined
                }
              >
                {entry.label}
                {isRoot ? " · 기본" : ""}
                {isPast ? ` (v${entry.candidateVersion} 열람)` : ""} ({entry.totalCount}건)
              </button>
            );
          })}
          {hasMoreHistory && onLoadMoreHistory && (
            <button
              type="button"
              className="btn-secondary"
              disabled={loadingMoreHistory}
              onClick={onLoadMoreHistory}
            >
              {loadingMoreHistory ? "이력 불러오는 중..." : "이전 결과 더보기"}
            </button>
          )}
        </div>

        <div className="scope-status-bar">
          <span className="scope-basis-text">
            다음 검색 기준: <strong>{nextScopeText}</strong>
          </span>
          {canReturnToBase && onResetToBasePool && (
            <button
              type="button"
              className="btn-secondary"
              disabled={loadingPage}
              onClick={onResetToBasePool}
            >
              ↩ 1차 기본 후보로 돌아가기
            </button>
          )}
        </div>
      </div>

      <UnverifiableResults
        key={liveResult.resultId}
        issues={liveResult.unverifiable}
        ruleMap={ruleMap}
      />

      {rows.length === 0 ? (
        <div className="empty-roster">
          <div>필수 조건을 충족한 지원서가 없습니다.</div>
          <div style={{ fontSize: "0.82rem", color: "#58616A" }}>
            좌측 AI 챗봇에서 새 질문을 입력하거나 조건을 수정해 다시 검색할 수 있습니다.
          </div>
        </div>
      ) : (
        <>
          <div className="table-scroll">
            <table className="portal-table">
              <caption className="sr-only">지원서 검색 결과 목록</caption>
              <thead>
                <tr>
                  <th scope="col">관심 표시</th>
                  <th scope="col">지원서 식별번호 (application_id)</th>
                  <th scope="col">연구 분야</th>
                  <th scope="col">우대 조건 충족</th>
                  <th scope="col">근거 자료</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const isStarred = shortlistIds.includes(row.application_id);
                  return (
                    <tr
                      key={row.application_id}
                      className={
                        inspectedRow?.application_id === row.application_id
                          ? "selected"
                          : ""
                      }
                      onClick={() => onSelectId(row.application_id)}
                    >
                      <td>
                        <button
                          type="button"
                          className={`star-btn ${isStarred ? "starred" : ""}`}
                          aria-pressed={isStarred}
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleShortlist(row.application_id);
                          }}
                        >
                          {isStarred ? "★ 담김" : "☆ 담기"}
                        </button>
                      </td>
                      <td>
                        <span className="app-id-code">{row.application_id}</span>
                      </td>
                      <td>{row.research_field || "미기재"}</td>
                      <td>
                        {row.matched_preferred.length === 0 ? (
                          <span style={{ color: "#58616A", fontSize: "0.82rem" }}>-</span>
                        ) : (
                          <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                            {row.matched_preferred.map((cid) => {
                              const rule = ruleMap.get(cid);
                              return (
                                <span key={cid} className="active-cond-tag">
                                  {rule ? formatRuleLabel(rule) : cid}
                                </span>
                              );
                            })}
                          </div>
                        )}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn-evidence"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectId(row.application_id);
                          }}
                        >
                          근거 자료 {row.evidence.length}건 보기
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <nav className="krds-pagination" aria-label="서버 커서 페이지 이동">
            <span className="page-info">
              조건 충족 {liveResult.totalCount}건 · 현재 {pageNumber}페이지 ({rows.length}건 표시)
            </span>
            <div className="page-btn-group">
              <button
                type="button"
                className="page-btn"
                disabled={!hasPrevPage || loadingPage}
                onClick={onPrevPage}
              >
                이전 페이지
              </button>
              <span className="page-btn active" aria-current="page">
                {pageNumber}
              </span>
              <button
                type="button"
                className="page-btn"
                disabled={!hasNextPage || loadingPage}
                onClick={onNextPage}
              >
                {loadingPage ? "불러오는 중..." : "다음 페이지"}
              </button>
            </div>
          </nav>
        </>
      )}

      {inspectedRow && (
        <div
          className="dossier-overlay"
          role="dialog"
          aria-modal="true"
          aria-label={`지원서 ${inspectedRow.application_id} 심사 근거 상세`}
          onClick={(e) => {
            if (e.target === e.currentTarget) onSelectId(null);
          }}
        >
          <aside className="dossier-panel">
            <div className="dossier-nav">
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={rows.length <= 1 || currentIdx < 0}
                  onClick={() => stepRow(-1)}
                >
                  ← 이전 지원서
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={rows.length <= 1 || currentIdx < 0}
                  onClick={() => stepRow(1)}
                >
                  다음 지원서 →
                </button>
                {currentIdx >= 0 && (
                  <span style={{ fontSize: "0.78rem", color: "#58616A", fontWeight: 700 }}>
                    {currentIdx + 1} / {rows.length}
                  </span>
                )}
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <button
                  type="button"
                  className={`star-btn ${
                    shortlistIds.includes(inspectedRow.application_id) ? "starred" : ""
                  }`}
                  onClick={() => onToggleShortlist(inspectedRow.application_id)}
                >
                  {shortlistIds.includes(inspectedRow.application_id)
                    ? "★ 관심 담김"
                    : "☆ 관심 담기"}
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => onSelectId(null)}
                >
                  닫기
                </button>
              </div>
            </div>

            <div className="dossier-head">
              <h2 className="dossier-title">
                <span>지원서 {inspectedRow.application_id} 심사 근거 상세</span>
              </h2>
              <p className="dossier-sub">
                연구 분야: {inspectedRow.research_field || "미기재"} · 결과 출처:{" "}
                {sourceBadge.label}
              </p>
            </div>

            <div className="dossier-body">
              {inspectedRow.matched_preferred.length > 0 && (
                <div>
                  <h3 className="dossier-sec-title">충족한 우대 조건</h3>
                  <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                    {inspectedRow.matched_preferred.map((cid) => {
                      const rule = ruleMap.get(cid);
                      return (
                        <div key={cid} style={{ fontSize: "0.88rem" }}>
                          <span style={{ color: "#0F766E", fontWeight: 700 }}>✓</span>{" "}
                          {rule ? formatRuleLabel(rule) : cid}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div>
                <h3 className="dossier-sec-title">
                  연결 근거 자료 ({inspectedRow.evidence.length}건)
                </h3>
                <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                  {inspectedRow.evidence.map((ev, idx) => {
                    const linkedRule = ruleMap.get(ev.criterion_id);
                    return (
                      <div key={`${ev.id}-${idx}`} className="paper-card">
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "8px",
                            marginBottom: "4px",
                          }}
                        >
                          <span className={`evidence-type-badge ${ev.type}`}>
                            {formatEvidenceTypeLabel(ev.type)}
                          </span>
                          <span className="paper-title">{ev.title}</span>
                        </div>
                        <div className="paper-meta">
                          원문 ID: {ev.id} · 연결 조건:{" "}
                          {linkedRule ? formatRuleLabel(linkedRule) : ev.criterion_id}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </aside>
        </div>
      )}
    </section>
  );
}

export default function CandidateWorkspace(props) {
  if (props.isLiveMode) {
    return (
      <LiveCandidateWorkspace
        liveResult={props.liveResult}
        liveResults={props.liveResults}
        liveCandidateVersion={props.liveCandidateVersion}
        liveRootResultId={props.liveRootResultId}
        liveActiveResultId={props.liveActiveResultId}
        liveNextSearchScope={props.liveNextSearchScope}
        livePendingSearch={props.livePendingSearch}
        liveConfirmed={props.liveConfirmed}
        selectedId={props.selectedProfId}
        onSelectId={props.onSelectProfId}
        shortlistIds={props.shortlistIds}
        onToggleShortlist={props.onToggleShortlist}
        pageNumber={props.livePageNumber}
        pageSize={props.livePageSize}
        hasPrevPage={props.liveHasPrevPage}
        hasNextPage={props.liveHasNextPage}
        loadingPage={props.livePagingLoading}
        hasMoreHistory={props.liveHasMoreHistory}
        loadingMoreHistory={props.liveLoadingMoreHistory}
        onPrevPage={props.onLivePrevPage}
        onNextPage={props.onLiveNextPage}
        onChangePageSize={props.onLivePageSizeChange}
        onSelectResultTab={props.onSelectLiveResultTab}
        onResetToBasePool={props.onResetLiveToBasePool}
        onLoadMoreHistory={props.onLoadMoreHistory}
        onRunPendingSearch={props.onRunPendingSearch}
        onRunConfirmedSearch={props.onRunConfirmedSearch}
      />
    );
  }

  const {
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
  } = props;

  const { basePool, results, activeResultId, uploadedDoc } = activeConv;

  const [browseAllDb, setBrowseAllDb] = useState(false);
  const [tableQuery, setTableQuery] = useState("");
  const [pageSize, setPageSize] = useState(10);
  const [currentPage, setCurrentPage] = useState(1);

  const activeResult = activeResultId
    ? results.find((r) => r.id === activeResultId) || null
    : null;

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
            좌측 AI 챗봇에서 채용 조건을 입력하거나 공고문을 올려 조건을 확정하면 해당하는 후보 목록이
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
