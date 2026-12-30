import { useEffect, useRef } from "react";
import { formatGroupLabel } from "../utils/criteriaModel.js";

const SOURCE_META = {
  db: { label: "DB 공식 데이터", cls: "db" },
  doc: { label: "업로드 공고문", cls: "doc" },
  ai: { label: "AI 일반 안내 (참고용)", cls: "ai" },
};

const OFFLINE_FOLLOWUP_CHIPS = [
  { label: "최근 3년 SCIE 4편 이상", prompt: "최근 3년 SCIE 4편 이상으로 좁혀줘" },
  { label: "전자과·컴공과만", prompt: "전자과, 컴공과만 좁혀줘" },
  { label: "부교수 이상만", prompt: "부교수 이상만 좁혀줘" },
  { label: "김민수 교수 상세", prompt: "김민수 교수 논문 상세 보여줘" },
  { label: "필수 조건 변경", prompt: "필수 조건 변경하고 싶어" },
];

export default function ChatbotPanel({
  isLiveMode,
  activeConv,
  activeResult,
  scopeCount,
  inputText,
  onChangeInputText,
  onSendPrompt,
  asOfDate,
  onChangeAsOfDate,
  quickButtons,
  isContextLocked,
  liveBusy,
  hasPendingCriteria,
  onFocusCriteria,
  onFocusWorkspace,
  onLoadMoreMessages,
  onRequestFileUpload,
  onUploadSampleDoc,
  onRemoveDocument,
  isDraggingFile,
  onDragOverFile,
  onDragLeaveFile,
  onDropFile,
}) {
  const messagesRef = useRef(null);
  const textareaRef = useRef(null);
  const prevMsgCountRef = useRef(activeConv.messages.length);

  useEffect(() => {
    const count = activeConv.messages.length;
    const list = messagesRef.current;
    if (list && (count > prevMsgCountRef.current || liveBusy)) {
      list.scrollTo({ top: list.scrollHeight, behavior: "smooth" });
    }
    prevMsgCountRef.current = count;
  }, [activeConv.messages.length, liveBusy]);

  useEffect(() => {
    prevMsgCountRef.current = activeConv.messages.length;
    const list = messagesRef.current;
    if (list) {
      list.scrollTop = list.scrollHeight;
    }
  }, [activeConv.id]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    if (!inputText) {
      el.style.height = "44px";
      return;
    }
    el.style.height = "44px";
    el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
  }, [inputText]);

  const scopeBadgeText = isLiveMode
    ? activeConv.liveConfirmed
      ? `확정 조건 v${activeConv.liveConfirmed.criteria_version}`
      : activeConv.liveDraft
        ? "조건 초안 검토 중"
        : "새 검색 대기"
    : activeResult
      ? `${activeResult.id} (${activeResult.rows.length}명)`
      : activeConv.basePool
        ? `1차 기본 후보 (${activeConv.basePool.totalCount}명)`
        : `전체 후보 풀 (${scopeCount}명)`;

  const showFollowupChips = !isLiveMode && Boolean(activeConv.basePool);

  function handleSubmit(e) {
    e.preventDefault();
    if (!inputText.trim() || isContextLocked || liveBusy) return;
    onSendPrompt(inputText);
  }

  function handleKeyDown(e) {
    if (
      e.key === "Enter" &&
      !e.shiftKey &&
      !e.nativeEvent.isComposing &&
      e.keyCode !== 229
    ) {
      e.preventDefault();
      if (inputText.trim() && !isContextLocked && !liveBusy) {
        onSendPrompt(inputText);
      }
    }
  }

  return (
    <section
      className={`chat-pane ${isDraggingFile ? "dragging" : ""}`}
      aria-label="교수 채용 검색 AI 챗봇"
      onDragOver={!isLiveMode ? onDragOverFile : undefined}
      onDragLeave={!isLiveMode ? onDragLeaveFile : undefined}
      onDrop={!isLiveMode ? onDropFile : undefined}
    >
      <div className="chat-pane-head">
        <div className="chat-pane-title-wrap">
          <div className="chat-bot-avatar" aria-hidden="true">
            AI
          </div>
          <div>
            <h1 className="chat-pane-title">채용 검색 AI 챗봇</h1>
            <p className="chat-pane-sub">
              자연어로 조건을 입력하거나 후속 질문을 이어가세요
            </p>
          </div>
        </div>
        <span className="chat-scope-badge" title="현재 검색 범위">
          {scopeBadgeText}
        </span>
      </div>

      <div
        ref={messagesRef}
        className="chat-messages"
        role="log"
        aria-live="polite"
        aria-relevant="additions"
      >
        {activeConv.messages.length === 0 ? (
          <div className="chat-welcome">
            <div className="chat-bubble-row assistant">
              <div className="chat-bubble assistant">
                <div className="chat-bubble-meta">
                  <span className="src-badge ai">AI 안내</span>
                </div>
                <p className="chat-bubble-text">
                  안녕하세요. 교원 채용 조건 검색을 돕는 AI 챗봇입니다.
                  {"\n"}
                  원하시는 채용 조건을 대화하듯 입력해 주시면 조건 카드를 정리하고, 확정된
                  기준으로 지원서와 논문 근거를 조회합니다.
                </p>
              </div>
            </div>

            <div className="chat-starter-box">
              <div className="chat-starter-label">
                {isLiveMode ? "바로 시작해 보기 (M1 지원 예시)" : "자주 쓰는 채용 조건으로 시작"}
              </div>
              <div className="chat-starter-list">
                {quickButtons.map((cond) => (
                  <button
                    key={cond}
                    type="button"
                    className="chat-starter-btn"
                    disabled={isContextLocked || liveBusy}
                    onClick={() =>
                      onSendPrompt(isLiveMode ? cond : `${cond} 채용 조건으로 검색해줘`)
                    }
                  >
                    {cond}
                  </button>
                ))}
              </div>
            </div>

            {!isLiveMode && (
              <div className="chat-upload-card">
                <div className="upload-card-title">채용 공고 파일로 조건 자동 추출</div>
                <div className="upload-card-sub">
                  PDF · DOCX · HWP · TXT (최대 20MB) 파일을 이 창에 끌어다 놓거나 선택하세요.
                </div>
                <div className="upload-btn-row">
                  <button
                    type="button"
                    className="btn-primary"
                    style={{ flex: 1 }}
                    disabled={isContextLocked}
                    onClick={onRequestFileUpload}
                  >
                    공고 파일 선택
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={isContextLocked}
                    onClick={onUploadSampleDoc}
                  >
                    샘플 공고 체험
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          activeConv.messages.map((msg) => {
            if (msg.role === "user") {
              return (
                <div key={msg.id} className="chat-bubble-row user">
                  <div className="chat-bubble user">
                    <p className="chat-bubble-text">{msg.text}</p>
                    <div className="chat-bubble-time">{msg.time}</div>
                  </div>
                </div>
              );
            }

            const src = SOURCE_META[msg.source] || SOURCE_META.ai;
            const isDraftPending = Boolean(
              msg.criteriaDraft && !msg.criteriaDraft.confirmed
            );

            return (
              <div key={msg.id} className="chat-bubble-row assistant">
                <div className="chat-bubble assistant">
                  <div className="chat-bubble-meta">
                    <span className={`src-badge ${src.cls}`}>{src.label}</span>
                    <span className="chat-bubble-time">{msg.time}</span>
                  </div>
                  <p className="chat-bubble-text">{msg.text}</p>
                  {isDraftPending && (
                    <button
                      type="button"
                      className="chat-inline-action"
                      onClick={onFocusCriteria}
                    >
                      우측 조건 카드에서 확인·확정하기 →
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}

        {hasPendingCriteria && isLiveMode && (
          <div className="chat-status-chip-row">
            <button
              type="button"
              className="chat-inline-action"
              onClick={onFocusCriteria}
            >
              2단계 채용 조건 초안이 준비되었습니다 · 우측에서 확인·확정 →
            </button>
          </div>
        )}

        {isLiveMode && activeConv.liveConfirmed && (
          <div className="chat-confirmed-note">
            <strong>확정 조건 v{activeConv.liveConfirmed.criteria_version}:</strong>{" "}
            <span>{formatGroupLabel(activeConv.liveConfirmed.required)}</span>
            {activeConv.liveResult && (
              <button
                type="button"
                className="chat-inline-link"
                onClick={onFocusWorkspace}
              >
                결과 {activeConv.liveResult.totalCount}건 보기
              </button>
            )}
          </div>
        )}

        {isLiveMode && activeConv.messagesNextCursor && (
          <div className="chat-load-more">
            <button
              type="button"
              className="btn-secondary"
              disabled={liveBusy}
              onClick={onLoadMoreMessages}
            >
              {liveBusy ? "불러오는 중..." : "메시지 더 불러오기"}
            </button>
          </div>
        )}

        {liveBusy && (
          <div className="chat-bubble-row assistant" aria-label="응답 생성 중">
            <div className="chat-bubble assistant typing">
              <span className="typing-dots" aria-hidden="true">
                <span />
                <span />
                <span />
              </span>
              <span className="typing-label">요청을 분석하고 있습니다...</span>
            </div>
          </div>
        )}
      </div>

      <div className="chat-composer-wrap">
        {!isContextLocked && (activeConv.messages.length > 0 || showFollowupChips) && (
          <div className="chat-quick-strip" aria-label="추천 질문">
            {showFollowupChips
              ? OFFLINE_FOLLOWUP_CHIPS.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    className="chat-quick-chip"
                    disabled={liveBusy}
                    onClick={() => onSendPrompt(item.prompt)}
                  >
                    {item.label}
                  </button>
                ))
              : quickButtons.slice(0, 4).map((cond) => (
                  <button
                    key={cond}
                    type="button"
                    className="chat-quick-chip"
                    disabled={liveBusy}
                    onClick={() =>
                      onSendPrompt(isLiveMode ? cond : `${cond} 채용 조건으로 검색해줘`)
                    }
                  >
                    {cond}
                  </button>
                ))}
          </div>
        )}

        <div className="chat-composer-tools">
          {isLiveMode ? (
            <label className="chat-date-tool">
              <span>기준일(선택)</span>
              <input
                type="date"
                className="criteria-date-input"
                value={asOfDate}
                disabled={liveBusy || isContextLocked}
                onChange={(e) => onChangeAsOfDate(e.target.value)}
              />
            </label>
          ) : (
            <div className="chat-file-tools">
              <button
                type="button"
                className="chat-tool-btn"
                disabled={isContextLocked}
                onClick={onRequestFileUpload}
              >
                + 공고 파일 첨부
              </button>
              {activeConv.uploadedDoc && (
                <span className="chat-attached-pill">
                  <span className="chat-attached-name">
                    {activeConv.uploadedDoc.fileName}
                  </span>
                  <button
                    type="button"
                    className="chat-attached-remove"
                    aria-label="첨부 공고 삭제"
                    disabled={isContextLocked}
                    onClick={onRemoveDocument}
                  >
                    ×
                  </button>
                </span>
              )}
            </div>
          )}
          <span className="chat-enter-hint">Enter 전송 · Shift+Enter 줄바꿈</span>
        </div>

        <form className="chat-composer-form" onSubmit={handleSubmit}>
          <textarea
            ref={textareaRef}
            rows={1}
            className="chat-textarea"
            aria-label="채용 조건 또는 질문 입력"
            disabled={isContextLocked || liveBusy}
            value={inputText}
            onChange={(e) => onChangeInputText(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              isContextLocked
                ? "대화 용량 초과 · 새 심사로 이어가 주세요"
                : isLiveMode
                  ? "채용 조건이나 질문을 입력하세요..."
                  : activeConv.basePool
                    ? "추가 조건 좁히기·교수 상세 질문 입력..."
                    : "채용 조건이나 질문을 입력하세요..."
            }
          />
          <button
            type="submit"
            className="btn-primary chat-send-btn"
            disabled={!inputText.trim() || isContextLocked || liveBusy}
          >
            {liveBusy ? "처리 중" : "전송"}
          </button>
        </form>
      </div>
    </section>
  );
}
