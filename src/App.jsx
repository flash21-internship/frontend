import { useEffect, useMemo, useRef, useState } from "react";
import CandidateWorkspace from "./components/CandidateWorkspace.jsx";
import CriteriaCard from "./components/CriteriaCard.jsx";
import HelpPanel from "./components/HelpPanel.jsx";
import LoginView from "./components/LoginView.jsx";
import TopBar from "./components/TopBar.jsx";
import {
  CONTEXT_LOCK_RATIO,
  CONTEXT_WARN_RATIO,
  MAX_CONTEXT_TOKENS,
  MOCK_PROFESSORS,
} from "./data/mockData.js";
import {
  fetchCurrentUser,
  fetchSystemStatus,
  logoutUser,
  runMockCriteriaSearch,
  simulateChatReply,
  simulateDocumentUpload,
} from "./services/api.js";

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const ALLOWED_EXTENSIONS = [".pdf", ".docx", ".doc", ".hwp", ".txt", ".md"];
const TEXT_SCALE_MAP = {
  normal: 1,
  large: 1.12,
  xlarge: 1.24,
};

function nowTime() {
  return new Date().toLocaleTimeString("ko-KR", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatFileSize(bytes) {
  if (!bytes) return "1.2 MB";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function isAllowedFile(fileName) {
  const lower = (fileName || "").toLowerCase();
  return ALLOWED_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

function createEmptyConversation(title = "2026 상반기 전임교원 채용", extras = {}) {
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
  db: { label: "DB 공식 데이터", cls: "db" },
  doc: { label: "업로드 공고문", cls: "doc" },
  ai: { label: "AI 일반 안내 (참고용)", cls: "ai" },
};

const QUICK_CONDITIONS = [
  "전자과, 컴공과 교수",
  "컴퓨터공학과 교수",
  "최근 3년 SCIE 2편 이상, AI 관련 박사",
  "최근 3년 SCIE 4편 이상",
  "부교수 이상",
];

export default function App() {
  const [authStatus, setAuthStatus] = useState("checking"); // 'checking' | 'authenticated' | 'unauthenticated' | 'offline'
  const [currentUser, setCurrentUser] = useState(null);

  const [conversations, setConversations] = useState(() => [createEmptyConversation()]);
  const [activeConvId, setActiveConvId] = useState(null);
  const [viewMode, setViewMode] = useState("table");
  const [selectedProfId, setSelectedProfId] = useState(null);
  const [inputText, setInputText] = useState("");
  const [shortlistIds, setShortlistIds] = useState([]);
  const [shortlistOnly, setShortlistOnly] = useState(false);
  const [sortBy, setSortBy] = useState("scie");
  const [textScale, setTextScale] = useState("normal");
  const [helpOpen, setHelpOpen] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [toastMsg, setToastMsg] = useState(null);
  const [systemStatus, setSystemStatus] = useState({
    live: false,
    backend: false,
    db: false,
    ai: false,
  });

  const fileInputRef = useRef(null);
  const toastTimerRef = useRef(null);

  const currentConvId = activeConvId || conversations[0].id;
  const activeConv =
    conversations.find((c) => c.id === currentConvId) || conversations[0];

  function showToast(msg) {
    setToastMsg(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMsg(null), 2400);
  }

  useEffect(() => {
    document.documentElement.style.setProperty(
      "--text-scale",
      String(TEXT_SCALE_MAP[textScale] ?? 1)
    );
  }, [textScale]);

  useEffect(() => {
    let active = true;
    Promise.all([fetchCurrentUser(), fetchSystemStatus()]).then(
      ([authRes, sysRes]) => {
        if (!active) return;
        setSystemStatus(sysRes);
        if (authRes.status === "authenticated") {
          setCurrentUser(authRes.user);
          setAuthStatus("authenticated");
        } else {
          setCurrentUser(null);
          setAuthStatus(authRes.status);
        }
      }
    );
    return () => {
      active = false;
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    function handleEsc(e) {
      if (e.key !== "Escape") return;
      if (helpOpen) {
        setHelpOpen(false);
      } else if (selectedProfId) {
        setSelectedProfId(null);
      }
    }
    window.addEventListener("keydown", handleEsc);
    return () => window.removeEventListener("keydown", handleEsc);
  }, [helpOpen, selectedProfId]);

  const contextRatio = Math.min(1, activeConv.contextTokens / MAX_CONTEXT_TOKENS);
  const isContextLocked = contextRatio >= CONTEXT_LOCK_RATIO;
  const isContextWarn = !isContextLocked && contextRatio >= CONTEXT_WARN_RATIO;

  const activeResult = activeConv.activeResultId
    ? activeConv.results.find((r) => r.id === activeConv.activeResultId) || null
    : null;

  const pendingCriteriaMsg = [...activeConv.messages]
    .reverse()
    .find((m) => m.criteriaDraft && !m.criteriaDraft.confirmed);

  const activeStep = pendingCriteriaMsg ? 2 : activeConv.basePool ? 3 : 1;

  const scopeRows = activeResult
    ? activeResult.rows
    : activeConv.basePool
      ? activeConv.basePool.rows
      : MOCK_PROFESSORS;

  const displayedRows = useMemo(() => {
    const filtered = shortlistOnly
      ? scopeRows.filter((p) => shortlistIds.includes(p.id))
      : [...scopeRows];

    filtered.sort((a, b) => {
      if (sortBy === "firstAuthor") return b.firstAuthorCount - a.firstAuthorCount;
      if (sortBy === "phdYear") return b.phdYear - a.phdYear;
      if (sortBy === "name") return a.name.localeCompare(b.name, "ko");
      return b.recent3yScieCount - a.recent3yScieCount;
    });
    return filtered;
  }, [scopeRows, shortlistOnly, shortlistIds, sortBy]);

  function updateActiveConv(updater) {
    setConversations((prev) =>
      prev.map((conv) => (conv.id === activeConv.id ? updater(conv) : conv))
    );
  }

  async function handleLogout() {
    if (currentUser && !currentUser.isDemo) {
      await logoutUser();
    }
    // 로그아웃 시 메모리의 심사 대화·관심 후보 상태를 즉시 초기화해 잔존 데이터 노출 방지
    setCurrentUser(null);
    setAuthStatus(systemStatus.live ? "unauthenticated" : "offline");
    setConversations([createEmptyConversation()]);
    setActiveConvId(null);
    setSelectedProfId(null);
    setShortlistIds([]);
    setShortlistOnly(false);
    setViewMode("table");
    setInputText("");
    showToast("안전하게 로그아웃되었습니다.");
  }

  function handleLoginSuccess(user) {
    setCurrentUser(user);
    setAuthStatus("authenticated");
    showToast(`${user.display_name}님, 환영합니다.`);
  }

  function handleDemoLogin() {
    setCurrentUser({
      user_id: "demo-officer",
      display_name: "김담당 주무관",
      isDemo: true,
    });
    setAuthStatus("offline");
    showToast("시연용 샘플 담당자로 접속했습니다.");
  }

  function handleToggleShortlist(profId) {
    const target = MOCK_PROFESSORS.find((p) => p.id === profId);
    setShortlistIds((prev) => {
      const exists = prev.includes(profId);
      if (exists) {
        if (target) showToast(`${target.name} 교수 관심 표시를 해제했습니다.`);
        return prev.filter((id) => id !== profId);
      }
      if (target) showToast(`${target.name} 교수를 관심 후보에 담았습니다.`);
      return [...prev, profId];
    });
  }

  function handleNewChat() {
    const next = createEmptyConversation(`새 교원 채용 심사 ${conversations.length + 1}`);
    setConversations((prev) => [next, ...prev]);
    setActiveConvId(next.id);
    setViewMode("table");
    setSelectedProfId(null);
    showToast("새 채용 심사를 시작했습니다.");
  }

  function handleDocumentUpload(fileName, fileBytes = null) {
    if (isContextLocked) return;
    if (!isAllowedFile(fileName)) {
      showToast("PDF, DOCX, DOC, HWP, TXT, MD 파일만 올릴 수 있습니다.");
      return;
    }
    if (fileBytes && fileBytes > MAX_UPLOAD_BYTES) {
      showToast("20MB 이하 파일만 올릴 수 있습니다.");
      return;
    }

    const { doc, criteria } = simulateDocumentUpload(fileName);
    const enrichedDoc = {
      ...doc,
      fileSizeLabel: formatFileSize(fileBytes),
    };

    const userMsg = {
      id: `m-${Date.now()}-u`,
      role: "user",
      text: `채용 공고 파일 업로드: ${enrichedDoc.fileName} (${enrichedDoc.fileSizeLabel})`,
      time: nowTime(),
    };
    const botMsg = {
      id: `m-${Date.now()}-a`,
      role: "assistant",
      source: "doc",
      text: `[${enrichedDoc.fileName}]에서 필수·우대 조건을 정리했습니다. 아래 2단계 조건 카드에서 내용을 검토한 뒤 확정 버튼을 눌러 주세요.`,
      criteriaDraft: criteria,
      time: nowTime(),
    };

    updateActiveConv((conv) => ({
      ...conv,
      title:
        conv.messages.length === 0
          ? enrichedDoc.fileName.replace(/\.[^.]+$/, "").slice(0, 22)
          : conv.title,
      updatedAt: nowTime(),
      uploadedDoc: enrichedDoc,
      contextTokens: Math.min(MAX_CONTEXT_TOKENS, conv.contextTokens + 1650),
      messages: [...conv.messages, userMsg, botMsg],
    }));
    setViewMode("table");
    setSelectedProfId(null);
    showToast("공고문에서 채용 조건을 추출했습니다.");
  }

  function handleRemoveDocument() {
    updateActiveConv((conv) => ({
      ...conv,
      uploadedDoc: null,
    }));
    if (viewMode === "doc") setViewMode("table");
    showToast("첨부된 공고 파일을 삭제했습니다.");
  }

  function handleFileChange(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    handleDocumentUpload(file.name, file.size);
    e.target.value = "";
  }

  function handleDropFile(e) {
    e.preventDefault();
    setIsDraggingFile(false);
    if (isContextLocked) return;
    const file = e.dataTransfer.files?.[0];
    if (file) {
      handleDocumentUpload(file.name, file.size);
    }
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
      text: `필수 조건을 확정하여 [1차 기본 후보 (버전 ${nextVersion})] 총 ${searchRes.totalCount}명을 고정했습니다. 이후 추가 검색은 이 기본 후보 안에서만 진행됩니다.`,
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
    setViewMode("table");
    setSelectedProfId(null);
    showToast(`1차 기본 후보 (${searchRes.totalCount}명)가 확정되었습니다.`);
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
      } else {
        const firstProf = reply.resultPayload.rows[0];
        if (firstProf) {
          setSelectedProfId(firstProf.id);
          setViewMode("table");
        }
      }
    }

    const botMsg = {
      id: `m-${Date.now()}-a`,
      role: "assistant",
      source: reply.source,
      text: reply.text,
      criteriaDraft: reply.criteriaDraft || null,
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
      setViewMode("table");
      setSelectedProfId(null);
      showToast(`추가 검색 결과 (${nextResultEntry.rows.length}명)가 반영되었습니다.`);
    }

    setInputText("");
  }

  function handleSelectResultId(rId) {
    const target = activeConv.results.find((r) => r.id === rId);
    if (!target) return;
    updateActiveConv((conv) => ({ ...conv, activeResultId: rId }));
    setSelectedProfId(null);
  }

  function handleResetToBasePool() {
    if (!activeConv.basePool) return;
    updateActiveConv((conv) => ({ ...conv, activeResultId: null }));
    setSelectedProfId(null);
    showToast("1차 기본 후보 목록으로 되돌렸습니다.");
  }

  function handleSimulateContextFull() {
    updateActiveConv((conv) => ({
      ...conv,
      contextTokens: Math.round(MAX_CONTEXT_TOKENS * 0.92),
    }));
  }

  function handleContinueInNewChat() {
    const parts = [];
    if (activeConv.uploadedDoc) parts.push(`공고문: ${activeConv.uploadedDoc.fileName}`);
    if (activeConv.basePool) {
      parts.push(`1차 기본 후보 (버전 ${activeConv.basePool.version}, ${activeConv.basePool.totalCount}명)`);
    }
    if (activeConv.results.length > 0) {
      parts.push(
        `추가 검색 기록: ${activeConv.results
          .map((r, i) => `추가 검색 ${i + 1}(${r.rows.length}명)`)
          .join(", ")}`
      );
    }
    const summaryNote = parts.join(" · ") || "이전 심사 기록을 이어받았습니다.";

    const continuedConv = createEmptyConversation(`${activeConv.title} (이어가기)`, {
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
          text: `이전 심사 내용을 정리해 새 화면으로 이어받았습니다.\n${summaryNote}`,
          time: nowTime(),
        },
      ],
    });

    setConversations((prev) => [continuedConv, ...prev]);
    setActiveConvId(continuedConv.id);
    setViewMode("table");
    setSelectedProfId(null);
    showToast("새 화면으로 심사 내용을 이어받았습니다.");
  }

  function handleScaleChange(scale) {
    setTextScale(scale);
    showToast(
      scale === "normal"
        ? "글자 크기를 보통으로 맞췄습니다."
        : scale === "large"
          ? "글자 크기를 크게 조절했습니다."
          : "글자 크기를 아주 크게 조절했습니다."
    );
  }

  if (authStatus === "checking") {
    return (
      <div className="login-page">
        <main className="login-main">
          <div className="login-card" style={{ textAlign: "center" }}>
            <p style={{ margin: 0, color: "#464C53" }}>로그인 상태를 확인하고 있습니다...</p>
          </div>
        </main>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <>
        <LoginView
          authStatus={authStatus}
          textScale={textScale}
          onChangeTextScale={handleScaleChange}
          onOpenHelp={() => setHelpOpen(true)}
          onLoginSuccess={handleLoginSuccess}
          onDemoLogin={handleDemoLogin}
        />
        <HelpPanel open={helpOpen} onClose={() => setHelpOpen(false)} />
        {toastMsg && (
          <div className="toast-pill" role="status" aria-live="polite">
            {toastMsg}
          </div>
        )}
      </>
    );
  }

  const activeMandatoryList =
    activeConv.basePool?.criteria?.mandatory?.filter((m) => m.enabled) || [];

  return (
    <div>
      <TopBar
        currentUser={currentUser}
        onLogout={handleLogout}
        conversations={conversations}
        activeConv={activeConv}
        onSelectConv={(id) => {
          setActiveConvId(id);
          setViewMode("table");
          setSelectedProfId(null);
        }}
        onNewChat={handleNewChat}
        contextRatio={contextRatio}
        isContextWarn={isContextWarn}
        isContextLocked={isContextLocked}
        onSimulateContextFull={handleSimulateContextFull}
        onOpenDocView={() => setViewMode("doc")}
        textScale={textScale}
        onChangeTextScale={handleScaleChange}
        onOpenHelp={() => setHelpOpen(true)}
        systemStatus={systemStatus}
      />

      <nav className="step-bar-wrap" aria-label="심사 진행 단계">
        <div className="step-bar">
          <div className={`step-item ${activeStep === 1 ? "active" : "done"}`}>
            <span className="step-num">{activeStep > 1 ? "✓" : "1"}</span>
            <span>채용 기준 입력</span>
          </div>
          <span className="step-arrow" aria-hidden="true">→</span>
          <div
            className={`step-item ${
              activeStep === 2 ? "active" : activeStep > 2 ? "done" : ""
            }`}
          >
            <span className="step-num">{activeStep > 2 ? "✓" : "2"}</span>
            <span>조건 확인 및 확정</span>
          </div>
          <span className="step-arrow" aria-hidden="true">→</span>
          <div className={`step-item ${activeStep === 3 ? "active" : ""}`}>
            <span className="step-num">3</span>
            <span>후보 검토 및 근거 논문 확인</span>
          </div>
        </div>
      </nav>

      <main id="main-content" tabIndex={-1} className="portal-main">
        {activeConv.summaryNote && (
          <div className="continued-banner">
            <strong>이전 심사에서 이어받은 화면입니다</strong>
            <span>{activeConv.summaryNote}</span>
          </div>
        )}

        {isContextLocked && (
          <div className="lock-banner" role="alert">
            <div>
              <strong>현재 심사 대화 용량이 가득 찼습니다</strong>
              <span>
                지금까지 확정한 채용 조건과 후보 목록을 그대로 정리해 새 화면에서 이어서 검색할 수
                있습니다.
              </span>
            </div>
            <button
              type="button"
              className="btn-primary"
              onClick={handleContinueInNewChat}
            >
              내용 정리 후 새 화면에서 이어가기
            </button>
          </div>
        )}

        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,.docx,.doc,.hwp,.txt,.md"
          style={{ display: "none" }}
          onChange={handleFileChange}
        />

        {!activeConv.basePool ? (
          <section className="hero-card" aria-label="1단계 채용 기준 입력">
            <div>
              <h1 className="hero-title">1단계 · 채용 조건을 입력하거나 공고문을 올려주세요</h1>
              <p className="hero-desc">
                조건을 직접 입력하거나 공고 파일을 끌어다 놓으면 자동으로 필수·우대 조건을 정리해
                드립니다.
              </p>
            </div>

            <div className="hero-grid">
              <div className="search-box-wrap">
                <form
                  className="search-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    sendPrompt(inputText);
                  }}
                >
                  <input
                    type="text"
                    className="search-input"
                    disabled={isContextLocked}
                    value={inputText}
                    onChange={(e) => setInputText(e.target.value)}
                    onKeyDown={(e) => {
                      if (
                        e.key === "Enter" &&
                        !e.nativeEvent.isComposing &&
                        e.keyCode !== 229
                      ) {
                        e.preventDefault();
                        sendPrompt(inputText);
                      }
                    }}
                    placeholder="예: 전자과, 컴공과 박사 중 최근 3년 SCIE 2편 이상인 교수 찾아줘"
                  />
                  <button
                    type="submit"
                    className="btn-primary"
                    disabled={!inputText.trim() || isContextLocked}
                  >
                    조건으로 검색
                  </button>
                </form>

                <div className="quick-cond-row">
                  <span className="quick-cond-label">자주 쓰는 조건:</span>
                  {QUICK_CONDITIONS.map((cond) => (
                    <button
                      key={cond}
                      type="button"
                      className="quick-cond-btn"
                      disabled={isContextLocked}
                      onClick={() => sendPrompt(`${cond} 채용 조건으로 검색해줘`)}
                    >
                      {cond}
                    </button>
                  ))}
                </div>
              </div>

              <div
                className={`upload-dropzone ${isDraggingFile ? "dragging" : ""}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDraggingFile(true);
                }}
                onDragLeave={() => setIsDraggingFile(false)}
                onDrop={handleDropFile}
              >
                <div className="upload-card-title">채용 공고 파일 올리기 (드래그 앤 드롭)</div>
                <div className="upload-card-sub">
                  지원 형식: PDF · DOCX · HWP · TXT (최대 20MB)
                </div>
                <div className="upload-btn-row">
                  <button
                    type="button"
                    className="btn-primary"
                    style={{ flex: 1 }}
                    disabled={isContextLocked}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    파일 선택
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={isContextLocked}
                    onClick={() =>
                      handleDocumentUpload("2026_상반기_AI학부_전임교원_채용공고.pdf")
                    }
                  >
                    샘플 체험
                  </button>
                </div>

                {activeConv.uploadedDoc && (
                  <div className="uploaded-file-row">
                    <span className="uploaded-file-name">
                      {activeConv.uploadedDoc.fileName} ({activeConv.uploadedDoc.fileSizeLabel})
                    </span>
                    <button
                      type="button"
                      className="btn-danger-outline"
                      onClick={handleRemoveDocument}
                    >
                      삭제
                    </button>
                  </div>
                )}
              </div>
            </div>
          </section>
        ) : (
          <section className="followup-card" aria-label="현재 후보 안에서 추가 검색">
            <div className="followup-head">
              <span className="followup-title">
                현재 후보 ({scopeRows.length}명) 안에서 조건 더 좁히기 · 추가 질문
              </span>
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={isContextLocked}
                  onClick={() => sendPrompt("필수 조건 변경하고 싶어")}
                >
                  필수 조건 변경하기
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={isContextLocked}
                  onClick={() => fileInputRef.current?.click()}
                >
                  공고 파일 다시 올리기
                </button>
              </div>
            </div>

            {activeMandatoryList.length > 0 && (
              <div className="active-cond-strip">
                <strong style={{ color: "#003675", fontWeight: 700 }}>확정된 필수 조건:</strong>
                {activeMandatoryList.map((c) => (
                  <span key={c.id} className="active-cond-tag">
                    {c.label}
                  </span>
                ))}
              </div>
            )}

            <form
              className="search-form"
              onSubmit={(e) => {
                e.preventDefault();
                sendPrompt(inputText);
              }}
            >
              <input
                type="text"
                className="search-input"
                disabled={isContextLocked}
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    !e.nativeEvent.isComposing &&
                    e.keyCode !== 229
                  ) {
                    e.preventDefault();
                    sendPrompt(inputText);
                  }
                }}
                placeholder="현재 후보 안에서 추가 조건 입력 (예: 최근 3년 SCIE 4편 이상 / 전자과, 컴공과 / 김민수 교수 논문 상세)"
              />
              <button
                type="submit"
                className="btn-primary"
                disabled={!inputText.trim() || isContextLocked}
              >
                후보 좁히기
              </button>
            </form>

            <div className="quick-cond-row">
              <span className="quick-cond-label">빠른 추가 검색:</span>
              <button
                type="button"
                className="quick-cond-btn"
                disabled={isContextLocked}
                onClick={() => sendPrompt("최근 3년 SCIE 4편 이상으로 좁혀줘")}
              >
                최근 3년 SCIE 4편 이상
              </button>
              <button
                type="button"
                className="quick-cond-btn"
                disabled={isContextLocked}
                onClick={() => sendPrompt("전자과, 컴공과만 좁혀줘")}
              >
                전자과·컴공과만
              </button>
              <button
                type="button"
                className="quick-cond-btn"
                disabled={isContextLocked}
                onClick={() => sendPrompt("부교수 이상만 좁혀줘")}
              >
                부교수 이상만
              </button>
              <button
                type="button"
                className="quick-cond-btn"
                disabled={isContextLocked}
                onClick={() => sendPrompt("김민수 교수 논문 상세 보여줘")}
              >
                김민수 교수(동명이인) 상세
              </button>
            </div>
          </section>
        )}

        {pendingCriteriaMsg && (
          <CriteriaCard
            key={pendingCriteriaMsg.id}
            criteria={pendingCriteriaMsg.criteriaDraft}
            hasExistingPool={Boolean(activeConv.basePool)}
            onConfirm={(confirmed) =>
              handleConfirmCriteria(pendingCriteriaMsg.id, confirmed)
            }
            onOpenDocCompare={activeConv.uploadedDoc ? () => setViewMode("doc") : null}
          />
        )}

        <CandidateWorkspace
          activeConv={activeConv}
          displayedRows={displayedRows}
          totalInScope={scopeRows.length}
          viewMode={viewMode}
          onChangeViewMode={setViewMode}
          selectedProfId={selectedProfId}
          onSelectProfId={setSelectedProfId}
          onSelectResultId={handleSelectResultId}
          onResetToBasePool={handleResetToBasePool}
          shortlistIds={shortlistIds}
          onToggleShortlist={handleToggleShortlist}
          shortlistOnly={shortlistOnly}
          onToggleShortlistOnly={() => setShortlistOnly((v) => !v)}
          sortBy={sortBy}
          onChangeSortBy={setSortBy}
        />

        {activeConv.messages.length > 0 && (
          <section className="qa-section" aria-label="검색 기록 및 안내 로그">
            <div className="qa-head">
              <h2 className="qa-title">검색 기록 및 답변 출처 ({activeConv.messages.length}건)</h2>
              <span style={{ fontSize: "0.78rem", color: "#58616A" }}>
                모든 답변은 DB 공식 데이터 · 업로드 공고문 · AI 일반 안내로 출처가 구분됩니다.
              </span>
            </div>
            <div className="qa-list">
              {[...activeConv.messages].reverse().map((msg) => {
                if (msg.role === "user") {
                  return (
                    <div key={msg.id} className="qa-item user">
                      <div className="qa-item-meta">
                        <strong style={{ fontSize: "0.82rem", fontWeight: 700, color: "#003675" }}>
                          담당자 요청
                        </strong>
                        <span style={{ fontSize: "0.765rem", color: "#58616A" }}>{msg.time}</span>
                      </div>
                      <p className="qa-text">{msg.text}</p>
                    </div>
                  );
                }
                const src = SOURCE_META[msg.source] || SOURCE_META.ai;
                return (
                  <div key={msg.id} className="qa-item">
                    <div className="qa-item-meta">
                      <span className={`src-badge ${src.cls}`}>{src.label}</span>
                      <span style={{ fontSize: "0.765rem", color: "#58616A" }}>{msg.time}</span>
                    </div>
                    <p className="qa-text">{msg.text}</p>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        <footer className="portal-footer-notice">
          AI는 채용 조건에 맞는 후보 검색과 근거 정리만 돕고, 최종 적격·채용 판단은 담당자가 직접
          결정합니다.
        </footer>
      </main>

      <HelpPanel open={helpOpen} onClose={() => setHelpOpen(false)} />

      {toastMsg && (
        <div className="toast-pill" role="status" aria-live="polite">
          {toastMsg}
        </div>
      )}
    </div>
  );
}
