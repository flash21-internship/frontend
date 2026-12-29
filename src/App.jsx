import { useEffect, useRef, useState } from "react";
import CandidateWorkspace from "./components/CandidateWorkspace.jsx";
import CriteriaCard from "./components/CriteriaCard.jsx";
import TopBar from "./components/TopBar.jsx";
import VariantBar from "./components/VariantBar.jsx";
import {
  CONTEXT_LOCK_RATIO,
  CONTEXT_WARN_RATIO,
  MAX_CONTEXT_TOKENS,
} from "./data/mockData.js";
import {
  fetchSystemStatus,
  runMockCriteriaSearch,
  simulateChatReply,
  simulateDocumentUpload,
} from "./services/api.js";
import VariantB from "./variants/VariantB.jsx";
import VariantC from "./variants/VariantC.jsx";
import VariantD from "./variants/VariantD.jsx";

function nowTime() {
  return new Date().toLocaleTimeString("ko-KR", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getInitialVariant() {
  const param = new URLSearchParams(window.location.search).get("variant");
  return ["a", "b", "c", "d"].includes(param) ? param : "a";
}

function createEmptyConversation(title = "새 채용 검토", extras = {}) {
  return {
    id: `conv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title,
    updatedAt: nowTime(),
    contextTokens: extras.contextTokens ?? 420,
    continuedFrom: extras.continuedFrom ?? null,
    summaryNote: extras.summaryNote ?? null,
    uploadedDoc: extras.uploadedDoc ?? null,
    basePool: extras.basePool ?? null,
    results: extras.results ?? [],
    activeResultId: extras.activeResultId ?? null,
    messages: extras.messages ?? [],
  };
}

const SOURCE_META = {
  db: { label: "DB 검색", cls: "db" },
  doc: { label: "업로드 문서", cls: "doc" },
  ai: { label: "AI 일반 답변", cls: "ai" },
};

export default function App() {
  const [activeVariant, setActiveVariant] = useState(getInitialVariant);
  const [conversations, setConversations] = useState(() => [createEmptyConversation()]);
  const [activeConvId, setActiveConvId] = useState(null);
  const [rightTab, setRightTab] = useState("table");
  const [selectedProfId, setSelectedProfId] = useState(null);
  const [inputText, setInputText] = useState("");
  const [systemStatus, setSystemStatus] = useState({
    live: false,
    backend: false,
    db: false,
    ai: false,
  });

  const fileInputRef = useRef(null);
  const chatEndRef = useRef(null);

  const currentConvId = activeConvId || conversations[0].id;
  const activeConv =
    conversations.find((c) => c.id === currentConvId) || conversations[0];

  useEffect(() => {
    fetchSystemStatus().then(setSystemStatus);
  }, []);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [activeConv.messages.length]);

  function handleSelectVariant(vId) {
    setActiveVariant(vId);
    const url = new URL(window.location.href);
    url.searchParams.set("variant", vId);
    window.history.replaceState({}, "", url);
  }

  const contextRatio = Math.min(1, activeConv.contextTokens / MAX_CONTEXT_TOKENS);
  const isContextLocked = contextRatio >= CONTEXT_LOCK_RATIO;
  const isContextWarn = !isContextLocked && contextRatio >= CONTEXT_WARN_RATIO;

  const activeResult = activeConv.activeResultId
    ? activeConv.results.find((r) => r.id === activeConv.activeResultId) || null
    : null;

  function updateActiveConv(updater) {
    setConversations((prev) =>
      prev.map((conv) => (conv.id === activeConv.id ? updater(conv) : conv))
    );
  }

  function handleNewChat() {
    const next = createEmptyConversation();
    setConversations((prev) => [next, ...prev]);
    setActiveConvId(next.id);
    setRightTab("table");
    setSelectedProfId(null);
  }

  function handleDocumentUpload(fileName) {
    if (isContextLocked) return;
    const { doc, criteria } = simulateDocumentUpload(fileName);
    const userMsg = {
      id: `m-${Date.now()}-u`,
      role: "user",
      text: "채용 공고 문서에서 조건을 추출해 주세요.",
      attachment: doc.fileName,
      time: nowTime(),
    };
    const botMsg = {
      id: `m-${Date.now()}-a`,
      role: "assistant",
      source: "doc",
      text: `[${doc.fileName}]에서 채용 조건을 추출했습니다. 조건을 확인·수정한 뒤 확정하면 우측 후보군 표가 갱신됩니다.`,
      criteriaDraft: criteria,
      time: nowTime(),
    };

    updateActiveConv((conv) => ({
      ...conv,
      title:
        conv.messages.length === 0
          ? doc.fileName.replace(/\.[^.]+$/, "").slice(0, 22)
          : conv.title,
      updatedAt: nowTime(),
      uploadedDoc: doc,
      contextTokens: Math.min(MAX_CONTEXT_TOKENS, conv.contextTokens + 1650),
      messages: [...conv.messages, userMsg, botMsg],
    }));
    setRightTab("doc");
  }

  function handleFileChange(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    handleDocumentUpload(file.name);
    e.target.value = "";
  }

  function handleConfirmCriteria(messageId, confirmedCriteria) {
    const searchRes = runMockCriteriaSearch({ criteria: confirmedCriteria });
    const nextVersion = activeConv.basePool ? activeConv.basePool.version + 1 : 1;
    const basePoolObj = {
      version: nextVersion,
      totalCount: searchRes.totalCount,
      candidateIds: searchRes.candidateIds,
      rows: searchRes.rows,
      criteria: confirmedCriteria,
      unverifiedItems: searchRes.unverifiedItems,
    };

    const resultMessage = {
      id: `m-${Date.now()}-res`,
      role: "assistant",
      source: "db",
      text: `기본 후보군 v${nextVersion} (${searchRes.totalCount}명)을 확정해 후보 표에 반영했습니다.`,
      linkedResultId: "BASE",
      linkedCount: searchRes.totalCount,
      time: nowTime(),
    };

    updateActiveConv((conv) => ({
      ...conv,
      updatedAt: nowTime(),
      basePool: basePoolObj,
      activeResultId: null,
      contextTokens: Math.min(MAX_CONTEXT_TOKENS, conv.contextTokens + 1480),
      messages: [
        ...conv.messages.map((m) =>
          m.id === messageId
            ? { ...m, criteriaDraft: { ...confirmedCriteria, confirmed: true } }
            : m
        ),
        resultMessage,
      ],
    }));
    setRightTab("table");
    setSelectedProfId(searchRes.rows[0]?.id || null);
  }

  function sendPrompt(rawText) {
    const text = rawText.trim();
    if (!text || isContextLocked) return;

    const userMsg = {
      id: `m-${Date.now()}-u`,
      role: "user",
      text,
      time: nowTime(),
    };

    const reply = simulateChatReply({
      text,
      activePool: activeConv.basePool,
      activeResult,
      uploadedDoc: activeConv.uploadedDoc,
    });

    let nextResultEntry = null;
    let linkedResultId = null;
    let linkedCount = null;

    if (reply.resultPayload) {
      if (reply.resultPayload.isFollowUp) {
        const nextNum = activeConv.results.length + 1;
        const rId = `R${nextNum}`;
        nextResultEntry = {
          id: rId,
          label: reply.resultPayload.label,
          scopeName: reply.resultPayload.scopeName,
          rows: reply.resultPayload.rows,
          candidateIds: reply.resultPayload.candidateIds,
          unverifiedItems: reply.resultPayload.unverifiedItems,
        };
        linkedResultId = rId;
        linkedCount = reply.resultPayload.rows.length;
      } else {
        const firstProf = reply.resultPayload.rows[0];
        if (firstProf) {
          setSelectedProfId(firstProf.id);
          setRightTab("table");
        }
      }
    }

    const botMsg = {
      id: `m-${Date.now()}-a`,
      role: "assistant",
      source: reply.source,
      text: reply.text,
      criteriaDraft: reply.criteriaDraft || null,
      linkedResultId,
      linkedCount,
      time: nowTime(),
    };

    updateActiveConv((conv) => {
      const updatedResults = nextResultEntry
        ? [...conv.results, nextResultEntry]
        : conv.results;
      const nextActiveResultId =
        nextResultEntry && nextResultEntry.rows.length > 0
          ? nextResultEntry.id
          : conv.activeResultId;

      return {
        ...conv,
        title: conv.messages.length === 0 ? text.slice(0, 22) : conv.title,
        updatedAt: nowTime(),
        results: updatedResults,
        activeResultId: nextActiveResultId,
        contextTokens: Math.min(
          MAX_CONTEXT_TOKENS,
          conv.contextTokens + (reply.tokenCost || 1000)
        ),
        messages: [...conv.messages, userMsg, botMsg],
      };
    });

    if (nextResultEntry) {
      setRightTab("table");
      setSelectedProfId(nextResultEntry.rows[0]?.id || null);
    }

    setInputText("");
  }

  function handleSelectResultId(rId) {
    const target = activeConv.results.find((r) => r.id === rId);
    if (!target) return;
    updateActiveConv((conv) => ({ ...conv, activeResultId: rId }));
    setSelectedProfId(target.rows[0]?.id || null);
  }

  function handleResetToBasePool() {
    if (!activeConv.basePool) return;
    updateActiveConv((conv) => ({ ...conv, activeResultId: null }));
    setSelectedProfId(activeConv.basePool.rows[0]?.id || null);
  }

  function handleSimulateContextFull() {
    updateActiveConv((conv) => ({
      ...conv,
      contextTokens: Math.round(MAX_CONTEXT_TOKENS * 0.92),
    }));
  }

  function handleContinueInNewChat() {
    const parts = [];
    if (activeConv.uploadedDoc) parts.push(`문서: ${activeConv.uploadedDoc.fileName}`);
    if (activeConv.basePool) {
      parts.push(`기본 후보군 v${activeConv.basePool.version} (${activeConv.basePool.totalCount}명)`);
    }
    if (activeConv.results.length > 0) {
      parts.push(`이력: ${activeConv.results.map((r) => `${r.id}(${r.rows.length}명)`).join(", ")}`);
    }
    const summaryNote = parts.join(" · ") || "이전 대화 요약이 복원되었습니다.";

    const continuedConv = createEmptyConversation(`${activeConv.title} · 이어가기`, {
      continuedFrom: activeConv.id,
      summaryNote,
      uploadedDoc: activeConv.uploadedDoc,
      basePool: activeConv.basePool,
      results: activeConv.results,
      activeResultId: activeConv.activeResultId,
      contextTokens: 1240,
      messages: [
        {
          id: `m-${Date.now()}-sys`,
          role: "assistant",
          source: "ai",
          text: `이전 대화 요약과 후보군·이력을 새 세션으로 복원했습니다.\n${summaryNote}`,
          time: nowTime(),
        },
      ],
    });

    setConversations((prev) => [continuedConv, ...prev]);
    setActiveConvId(continuedConv.id);
    setRightTab("table");
  }

  const sharedState = {
    conversations,
    activeConv,
    activeResult,
    selectedProfId,
    inputText,
    contextRatio,
    isContextWarn,
    isContextLocked,
    systemStatus,
  };

  const sharedActions = {
    onSelectConv: (id) => {
      setActiveConvId(id);
      setRightTab("table");
      setSelectedProfId(null);
    },
    onNewChat: handleNewChat,
    onDocumentUpload: handleDocumentUpload,
    onConfirmCriteria: handleConfirmCriteria,
    onSendPrompt: sendPrompt,
    onChangeInput: setInputText,
    onSelectProfId: setSelectedProfId,
    onSelectResultId: handleSelectResultId,
    onResetToBasePool: handleResetToBasePool,
    onSimulateContextFull: handleSimulateContextFull,
    onContinueInNewChat: handleContinueInNewChat,
  };

  const activeMandatoryList =
    activeConv.basePool?.criteria?.mandatory?.filter((m) => m.enabled) || [];

  return (
    <div className="app-root">
      <VariantBar
        activeVariant={activeVariant}
        onSelectVariant={handleSelectVariant}
      />

      {activeVariant === "b" && (
        <VariantB state={sharedState} actions={sharedActions} />
      )}

      {activeVariant === "c" && (
        <VariantC state={sharedState} actions={sharedActions} />
      )}

      {activeVariant === "d" && (
        <VariantD state={sharedState} actions={sharedActions} />
      )}

      {activeVariant === "a" && (
        <div className="wb-shell">
          <TopBar
            conversations={conversations}
            activeConv={activeConv}
            onSelectConv={sharedActions.onSelectConv}
            onNewChat={handleNewChat}
            contextRatio={contextRatio}
            isContextWarn={isContextWarn}
            isContextLocked={isContextLocked}
            onSimulateContextFull={handleSimulateContextFull}
            systemStatus={systemStatus}
          />

          <main className="wb-main">
            <section className="wb-left" aria-label="질의 및 조건 패널">
              <div className="pane-bar">
                <span className="pane-bar-title">질의 · 조건 추출</span>
                <span style={{ fontSize: "11px", color: "#84847f" }}>
                  {activeResult
                    ? `범위: ${activeResult.id}`
                    : activeConv.basePool
                      ? `범위: 기본 후보군 v${activeConv.basePool.version}`
                      : "범위: 전체 DB"}
                </span>
              </div>

              {activeMandatoryList.length > 0 && (
                <div className="pinned-criteria-strip">
                  <div className="pinned-label">
                    <span>적용 중인 필수 조건 (v{activeConv.basePool.version})</span>
                    <button
                      type="button"
                      className="btn-ghost"
                      style={{ padding: "1px 5px", fontSize: "11px" }}
                      onClick={() => sendPrompt("필수 조건 변경하고 싶어")}
                    >
                      수정
                    </button>
                  </div>
                  <div className="pinned-tags">
                    {activeMandatoryList.map((c) => (
                      <span key={c.id} className="pill-cond">
                        {c.label}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="chat-feed">
                {activeConv.summaryNote && (
                  <div className="continued-strip">
                    <strong>이전 세션에서 이어짐</strong>
                    <span>{activeConv.summaryNote}</span>
                  </div>
                )}

                {activeConv.messages.length === 0 ? (
                  <div className="left-empty">
                    <h2 className="left-empty-title">조건 입력 또는 공고 업로드</h2>
                    <p className="left-empty-desc">
                      채용 조건을 입력하거나 공고 PDF를 올리면 조건 카드를 생성하고, 확정 시 우측
                      테이블에 후보군과 근거 논문을 표시합니다.
                    </p>

                    <div className="quick-actions-col">
                      <button
                        type="button"
                        className="action-row-btn"
                        onClick={() =>
                          handleDocumentUpload("2026_상반기_AI학부_전임교원_채용공고.pdf")
                        }
                      >
                        <span>2026 AI학부 채용공고 PDF 불러오기</span>
                        <span className="action-row-tag">문서</span>
                      </button>
                      <button
                        type="button"
                        className="action-row-btn"
                        onClick={() => sendPrompt("전자과, 컴공과 교수 채용 조건 검색해줘")}
                      >
                        <span>전자과, 컴공과 교수 조건 검색</span>
                        <span className="action-row-tag">DB</span>
                      </button>
                      <button
                        type="button"
                        className="action-row-btn"
                        onClick={() =>
                          sendPrompt("최근 3년 SCIE 2편 이상, AI 관련 박사 교수 찾아줘")
                        }
                      >
                        <span>최근 3년 SCIE 2편 이상 조건 추출</span>
                        <span className="action-row-tag">DB</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  activeConv.messages.map((msg) => {
                    if (msg.role === "user") {
                      return (
                        <div key={msg.id} className="msg-item user">
                          <div className="msg-user-box">
                            <div>{msg.text}</div>
                            {msg.attachment && (
                              <span className="msg-file-tag">{msg.attachment}</span>
                            )}
                          </div>
                          <span className="msg-time">{msg.time}</span>
                        </div>
                      );
                    }

                    const src = SOURCE_META[msg.source] || SOURCE_META.ai;
                    return (
                      <div key={msg.id} className="msg-item">
                        <div className="msg-bot-box">
                          <div className="msg-bot-head">
                            <span className={`src-chip ${src.cls}`}>● {src.label}</span>
                            <span className="msg-time">{msg.time}</span>
                          </div>

                          <p className="msg-text">{msg.text}</p>

                          {msg.source === "ai" && !msg.criteriaDraft && (
                            <div className="ai-note">
                              교수 개인 실적은 우측 DB 검색 결과와 근거 논문을 확인하세요.
                            </div>
                          )}

                          {msg.linkedResultId && (
                            <button
                              type="button"
                              className="msg-result-link"
                              onClick={() => {
                                setRightTab("table");
                                if (msg.linkedResultId === "BASE") {
                                  handleResetToBasePool();
                                } else {
                                  handleSelectResultId(msg.linkedResultId);
                                }
                              }}
                            >
                              우측 표에서 {msg.linkedResultId} ({msg.linkedCount}명) 보기 →
                            </button>
                          )}

                          {msg.criteriaDraft && (
                            <CriteriaCard
                              criteria={msg.criteriaDraft}
                              hasExistingPool={Boolean(activeConv.basePool)}
                              onConfirm={(confirmed) =>
                                handleConfirmCriteria(msg.id, confirmed)
                              }
                              onOpenDocCompare={
                                activeConv.uploadedDoc ? () => setRightTab("doc") : null
                              }
                            />
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={chatEndRef} />
              </div>

              <div className="left-composer">
                {isContextLocked ? (
                  <div className="lock-box" role="alert">
                    <strong>16K 컨텍스트 한도 도달 · 입력 잠금</strong>
                    <span>조건과 기본 후보군·결과 이력을 유지한 채 새 세션으로 이어갑니다.</span>
                    <button
                      type="button"
                      className="btn-primary"
                      onClick={handleContinueInNewChat}
                    >
                      요약 후 새 세션으로 이어가기
                    </button>
                  </div>
                ) : (
                  <>
                    {activeConv.basePool && (
                      <div className="quick-chips">
                        <button
                          type="button"
                          className="quick-chip"
                          onClick={() => sendPrompt("SCIE 4편 이상으로 좁혀줘")}
                        >
                          SCIE 4편+
                        </button>
                        <button
                          type="button"
                          className="quick-chip"
                          onClick={() => sendPrompt("전자과, 컴공과만 좁혀줘")}
                        >
                          전자과·컴공과
                        </button>
                        <button
                          type="button"
                          className="quick-chip"
                          onClick={() => sendPrompt("NLP, LLM 분야만 좁혀줘")}
                        >
                          NLP/LLM
                        </button>
                        <button
                          type="button"
                          className="quick-chip"
                          onClick={() => sendPrompt("김민수 교수 논문 상세")}
                        >
                          김민수 상세
                        </button>
                      </div>
                    )}

                    <form
                      className="composer-box"
                      onSubmit={(e) => {
                        e.preventDefault();
                        sendPrompt(inputText);
                      }}
                    >
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".pdf,.docx,.doc,.txt,.md"
                        style={{ display: "none" }}
                        onChange={handleFileChange}
                      />

                      <textarea
                        className="composer-input"
                        rows={2}
                        value={inputText}
                        onChange={(e) => setInputText(e.target.value)}
                        onKeyDown={(e) => {
                          if (
                            e.key === "Enter" &&
                            !e.shiftKey &&
                            !e.nativeEvent.isComposing &&
                            e.keyCode !== 229
                          ) {
                            e.preventDefault();
                            sendPrompt(inputText);
                          }
                        }}
                        placeholder={
                          activeConv.basePool
                            ? "후속 조건 입력 (예: 전자과, 컴공과 / SCIE 4편 이상)..."
                            : "채용 조건 입력 또는 공고 문서 첨부..."
                        }
                      />

                      <div className="composer-toolbar">
                        <button
                          type="button"
                          className="btn-ghost"
                          onClick={() => fileInputRef.current?.click()}
                        >
                          + 공고 첨부
                        </button>
                        <button
                          type="submit"
                          className="btn-primary"
                          disabled={!inputText.trim()}
                        >
                          실행
                        </button>
                      </div>
                    </form>
                  </>
                )}
              </div>
            </section>

            <CandidateWorkspace
              activeConv={activeConv}
              rightTab={rightTab}
              onChangeRightTab={setRightTab}
              selectedProfId={selectedProfId}
              onSelectProfId={setSelectedProfId}
              onSelectResultId={handleSelectResultId}
              onResetToBasePool={handleResetToBasePool}
            />
          </main>
        </div>
      )}
    </div>
  );
}
