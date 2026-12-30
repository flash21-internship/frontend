import { useEffect, useRef, useState } from "react";
import { MAX_CONTEXT_TOKENS } from "../data/mockData.js";

const SCALE_OPTIONS = [
  { id: "normal", label: "보통" },
  { id: "large", label: "크게" },
  { id: "xlarge", label: "아주 크게" },
];

export default function TopBar({
  currentUser,
  isLiveMode = false,
  busy = false,
  onLogout,
  conversations,
  activeConv,
  onSelectConv,
  onNewChat,
  hasMoreConversations = false,
  loadingMoreConversations = false,
  onLoadMoreConversations,
  contextRatio,
  isContextWarn,
  isContextLocked,
  onSimulateContextFull,
  onOpenDocView,
  textScale,
  onChangeTextScale,
  onOpenHelp,
  systemStatus,
}) {
  const [sessionOpen, setSessionOpen] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const navRef = useRef(null);

  useEffect(() => {
    function handleOutside(e) {
      if (navRef.current && !navRef.current.contains(e.target)) {
        setSessionOpen(false);
        setStatusOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  const pct = Math.round(contextRatio * 100);
  const capacityLabel = isContextLocked
    ? "대화 용량 초과"
    : isContextWarn
      ? `대화 용량 주의 (${pct}%)`
      : `대화 용량 여유 (${pct}%)`;

  return (
    <header className="gov-header" ref={navRef}>
      <a href="#main-content" className="skip-link">
        본문 바로가기
      </a>

      <div className="krds-masthead">
        <div className="krds-masthead-inner">
          <div className="masthead-left">
            <span className="masthead-badge">공식 지원</span>
            <span>교육기관 교원 채용 심사 지원 · AI 조건 검색 보조 도구</span>
          </div>

          <div className="masthead-right">
            <div className="scale-group" role="group" aria-label="화면 글자 크기 조절">
              <span className="scale-label">글자 크기</span>
              {SCALE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`scale-btn ${textScale === opt.id ? "active" : ""}`}
                  aria-pressed={textScale === opt.id}
                  onClick={() => onChangeTextScale(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              className="help-trigger-btn"
              onClick={onOpenHelp}
            >
              이용 안내
            </button>
          </div>
        </div>
      </div>

      <div className="gov-header-inner">
        <div className="gov-header-left">
          <div className="gov-brand">
            <span className="gov-emblem" aria-hidden="true">
              교
            </span>
            <span>교수 채용 후보 검색</span>
          </div>

          <span className="gov-sep" aria-hidden="true" />

          <div className="popover-anchor">
            <button
              type="button"
              className="session-select-btn"
              aria-expanded={sessionOpen}
              onClick={() => {
                setSessionOpen((v) => !v);
                setStatusOpen(false);
              }}
            >
              <span>{activeConv.title}</span>
              <span aria-hidden="true">▾</span>
            </button>

            {sessionOpen && (
              <div className="popover-menu" role="menu">
                {conversations.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    role="menuitem"
                    className={`popover-item ${c.id === activeConv.id ? "active" : ""}`}
                    onClick={() => {
                      onSelectConv(c.id);
                      setSessionOpen(false);
                    }}
                  >
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {c.title}
                    </span>
                    <span style={{ fontSize: "0.765rem", opacity: 0.75 }}>{c.updatedAt}</span>
                  </button>
                ))}
                {hasMoreConversations && onLoadMoreConversations && (
                  <>
                    <div className="popover-divider" />
                    <button
                      type="button"
                      role="menuitem"
                      className="popover-item"
                      disabled={loadingMoreConversations}
                      onClick={() => onLoadMoreConversations()}
                    >
                      <span>
                        {loadingMoreConversations
                          ? "이전 심사 불러오는 중..."
                          : "이전 심사 더 불러오기"}
                      </span>
                    </button>
                  </>
                )}
                <div className="popover-divider" />
                <button
                  type="button"
                  role="menuitem"
                  className="popover-item"
                  disabled={busy}
                  onClick={() => {
                    onNewChat();
                    setSessionOpen(false);
                  }}
                >
                  <span>+ 새 심사 시작하기</span>
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="gov-header-right">
          {activeConv.uploadedDoc && (
            <button
              type="button"
              className="btn-secondary"
              onClick={onOpenDocView}
            >
              공고 원문 보기
            </button>
          )}

          <div className="popover-anchor">
            <button
              type="button"
              className={`cap-pill ${
                isContextLocked ? "locked" : isContextWarn ? "warn" : ""
              }`}
              aria-expanded={statusOpen}
              onClick={() => {
                setStatusOpen((v) => !v);
                setSessionOpen(false);
              }}
            >
              <span className="cap-dot" aria-hidden="true" />
              <span>{capacityLabel}</span>
            </button>

            {statusOpen && (
              <div className="popover-menu right">
                <div style={{ fontSize: "0.85rem", fontWeight: 700 }}>
                  심사 대화 용량 및 연결 상태
                </div>
                <div style={{ fontSize: "0.78rem", color: "#464C53" }}>
                  현재 사용량: {activeConv.contextTokens.toLocaleString()} /{" "}
                  {MAX_CONTEXT_TOKENS.toLocaleString()} ({pct}%)
                </div>
                <div className="popover-divider" />
                <div style={{ fontSize: "0.78rem", color: "#464C53", display: "flex", flexDirection: "column", gap: "4px" }}>
                  <span>검색 서버: {systemStatus.backend ? "정상 연결" : "시연용 샘플 데이터"}</span>
                  <span>교수 DB: {systemStatus.db ? "정상" : "연결 대기"}</span>
                  <span>AI 분석: {systemStatus.ai ? "정상" : "연결 대기"}</span>
                </div>
                {!isLiveMode && !isContextLocked && onSimulateContextFull && (
                  <>
                    <div className="popover-divider" />
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ width: "100%" }}
                      onClick={() => {
                        onSimulateContextFull();
                        setStatusOpen(false);
                      }}
                    >
                      용량 초과 안내 미리보기
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            className="btn-secondary"
            disabled={busy}
            onClick={onNewChat}
          >
            + 새 심사
          </button>

          {currentUser && (
            <div className="user-session-group">
              <span className="user-name-badge">
                {currentUser.display_name}
                {currentUser.isDemo ? " (시연)" : ""}
              </span>
              <button type="button" className="btn-secondary" onClick={onLogout}>
                로그아웃
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
