import { MAX_CONTEXT_TOKENS } from "../data/mockData.js";

export default function TopBar({
  conversations,
  activeConv,
  onSelectConv,
  onNewChat,
  contextRatio,
  isContextWarn,
  isContextLocked,
  onSimulateContextFull,
  systemStatus,
}) {
  return (
    <header className="wb-header">
      <div className="wb-header-left">
        <div className="wb-brand">
          <span className="wb-brand-mark" aria-hidden="true">
            F
          </span>
          <span>교수 채용 검색</span>
        </div>

        <span className="wb-divider-v" aria-hidden="true" />

        <select
          className="wb-session-select"
          value={activeConv.id}
          onChange={(e) => onSelectConv(e.target.value)}
          aria-label="대화 세션 선택"
        >
          {conversations.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
              {c.continuedFrom ? " (이어가기)" : ""}
            </option>
          ))}
        </select>

        <button type="button" className="btn-secondary" onClick={onNewChat}>
          + 새 세션
        </button>
      </div>

      <div className="wb-header-right">
        <div
          className={`ctx-meter ${
            isContextLocked ? "locked" : isContextWarn ? "warn" : ""
          }`}
          title={`컨텍스트 사용량: ${activeConv.contextTokens.toLocaleString()} / ${MAX_CONTEXT_TOKENS.toLocaleString()} tokens`}
        >
          <div className="ctx-bar">
            <div
              className="ctx-fill"
              style={{ width: `${Math.round(contextRatio * 100)}%` }}
            />
          </div>
          <span>
            {Math.round(contextRatio * 100)}% · 16K
          </span>
        </div>

        {!isContextLocked && (
          <button
            type="button"
            className="btn-ghost"
            onClick={onSimulateContextFull}
            title="컨텍스트 한도 도달 시뮬레이션"
          >
            한도 시뮬레이션
          </button>
        )}

        <div className="sys-status" title="백엔드 · DB · AI 연결 상태">
          <span className="sys-dot-wrap">
            <span className={`dot ${systemStatus.backend ? "ok" : ""}`} />
            API
          </span>
          <span className="sys-dot-wrap">
            <span className={`dot ${systemStatus.db ? "ok" : ""}`} />
            DB
          </span>
          <span className="sys-dot-wrap">
            <span className={`dot ${systemStatus.ai ? "ok" : ""}`} />
            AI
          </span>
        </div>
      </div>
    </header>
  );
}
