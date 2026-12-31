import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import CandidateWorkspace from "./components/CandidateWorkspace.jsx";
import ChatbotPanel from "./components/ChatbotPanel.jsx";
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
  cancelCriteria,
  createConversation,
  createIdempotencyKey,
  editCriteria,
  fetchCurrentUser,
  fetchSystemStatus,
  getApiErrorMessage,
  getCriteria,
  listConversations,
  listMessages,
  logoutUser,
  runMockCriteriaSearch,
  sendMessage,
  setUnauthorizedHandler,
  simulateChatReply,
  simulateDocumentUpload,
} from "./services/api.js";
import { getM2Client } from "./services/m2Client.js";
import {
  LIVE_M1_QUICK_PROMPTS,
  buildEditPayload,
  formatGroupLabel,
  normalizeLiveResult,
} from "./utils/criteriaModel.js";
import {
  applyCancelCriteriaDraft,
  applyHistoryResponse,
  applyLiveSearchResult,
  applySelectionState,
  buildConfirmScopeOptions,
  createInitialScope,
  extractPartialExtractionWarning,
  getActivePartialWarning,
  getCriteriaForResult,
  getRetryGuidance,
  isReadOnlyHistoryEntry,
  performTabSelection,
  restorePartialExtractionWarning,
} from "./utils/liveHistory.js";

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

function formatIsoTime(isoStr) {
  if (!isoStr) return nowTime();
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return nowTime();
  return d.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" });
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
    id: extras.id || `conv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    isLive: Boolean(extras.isLive),
    title,
    updatedAt: extras.updatedAt || nowTime(),
    contextTokens: extras.contextTokens ?? 420,
    inputLocked: Boolean(extras.inputLocked),
    continuedFrom: extras.continuedFrom ?? null,
    summaryNote: extras.summaryNote ?? null,
    uploadedDoc: extras.uploadedDoc ?? null,
    basePool: extras.basePool ?? null,
    results: extras.results ?? [],
    activeResultId: extras.activeResultId ?? null,
    rootResultId: extras.rootResultId ?? null,
    selectionRevision: extras.selectionRevision ?? 0,
    pendingSearch: extras.pendingSearch ?? null,
    historyNextCursor: extras.historyNextCursor ?? null,
    criteriaVersion: extras.criteriaVersion ?? null,
    candidateVersion: extras.candidateVersion ?? null,
    liveDraft: extras.liveDraft ?? null,
    partialDraftWarning: extras.partialDraftWarning ?? null,
    liveConfirmed: extras.liveConfirmed ?? null,
    liveResult: extras.liveResult ?? null,
    liveResults: extras.liveResults ?? [],
    nextSearchScope: extras.nextSearchScope ?? createInitialScope(),
    liveCursorStack: extras.liveCursorStack ?? [null],
    livePageIndex: extras.livePageIndex ?? 0,
    messagesNextCursor: extras.messagesNextCursor ?? null,
    messages: extras.messages ?? [],
  };
}

function mapApiConversation(item) {
  return createEmptyConversation(item.title, {
    id: item.conversation_id,
    isLive: true,
    updatedAt: formatIsoTime(item.created_at),
    inputLocked: Boolean(item.input_locked),
    criteriaVersion: item.criteria_version ?? null,
    candidateVersion: item.candidate_version ?? null,
    activeResultId: item.active_result_id ?? null,
  });
}

function mapApiMessage(m) {
  return {
    id: m.message_id,
    role: m.role,
    source: m.role === "assistant" ? m.source ?? "ai" : undefined,
    intent: m.intent ?? null,
    text: m.content,
    time: formatIsoTime(m.created_at),
  };
}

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
  const [sessionNotice, setSessionNotice] = useState("");

  const [conversations, setConversations] = useState(() => [createEmptyConversation()]);
  const [activeConvId, setActiveConvId] = useState(null);
  const [conversationsNextCursor, setConversationsNextCursor] = useState(null);
  const [loadingMoreConvs, setLoadingMoreConvs] = useState(false);

  const [viewMode, setViewMode] = useState("table");
  const [selectedProfId, setSelectedProfId] = useState(null);
  const [inputText, setInputText] = useState("");
  const [asOfDate, setAsOfDate] = useState("");
  const [shortlistIds, setShortlistIds] = useState([]);
  const [shortlistOnly, setShortlistOnly] = useState(false);
  const [sortBy, setSortBy] = useState("scie");
  const [textScale, setTextScale] = useState("normal");
  const [helpOpen, setHelpOpen] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [toastMsg, setToastMsg] = useState(null);
  const [liveBusy, setLiveBusy] = useState(false);
  const [loadingMoreHistory, setLoadingMoreHistory] = useState(false);
  const [livePageSize, setLivePageSize] = useState(20);
  const [liveCriteriaError, setLiveCriteriaError] = useState("");
  const [pendingRetry, setPendingRetry] = useState(null);
  const [mobilePane, setMobilePane] = useState("chat"); // 'chat' | 'workspace'
  const [systemStatus, setSystemStatus] = useState({
    live: false,
    backend: false,
    db: false,
    ai: false,
  });

  const fileInputRef = useRef(null);
  const toastTimerRef = useRef(null);
  const criteriaSectionRef = useRef(null);
  const workspacePaneRef = useRef(null);
  const livePageSizeRef = useRef(livePageSize);
  livePageSizeRef.current = livePageSize;
  const newChatInFlightRef = useRef(false);
  const confirmInFlightRef = useRef(false);
  const historyLoadInFlightRef = useRef(false);
  const activeConvIdRef = useRef(null);
  const convGenRef = useRef(new Map());
  const resultFetchSeqRef = useRef(new Map());

  const bumpConvGen = useCallback((cid) => {
    if (!cid) return 0;
    const next = (convGenRef.current.get(cid) || 0) + 1;
    convGenRef.current.set(cid, next);
    return next;
  }, []);

  const isLiveMode = Boolean(currentUser && !currentUser.isDemo);
  const currentConvId = activeConvId || conversations[0]?.id;
  activeConvIdRef.current = currentConvId;
  const activeConv =
    conversations.find((c) => c.id === currentConvId) || conversations[0];

  const showToast = useCallback((msg) => {
    setToastMsg(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMsg(null), 2600);
  }, []);

  const clearClientSessionState = useCallback((notice = "") => {
    setCurrentUser(null);
    setSessionNotice(notice);
    setConversations([createEmptyConversation()]);
    setActiveConvId(null);
    setConversationsNextCursor(null);
    setSelectedProfId(null);
    setShortlistIds([]);
    setShortlistOnly(false);
    setViewMode("table");
    setInputText("");
    setLiveCriteriaError("");
    setPendingRetry(null);
  }, []);

  useEffect(() => {
    document.documentElement.style.setProperty(
      "--text-scale",
      String(TEXT_SCALE_MAP[textScale] ?? 1)
    );
  }, [textScale]);

  const hydrateLiveConversation = useCallback(
    async (cid, activeResultIdHint = null, pageSize = 20) => {
      const startGen = bumpConvGen(cid);
      const m2 = getM2Client();
      if (activeConvIdRef.current === cid) setLiveBusy(true);
      try {
        const [msgPage, critRes, historyRes] = await Promise.all([
          listMessages(cid, { limit: 50 }),
          getCriteria(cid),
          m2.listSearchResults(cid, { limit: 20 }).catch((err) => {
            // M1-only backend does not expose GET /results yet; preserve M1 flow without mock fallback
            if (err?.status === 404) return null;
            throw err;
          }),
        ]);
        if (convGenRef.current.get(cid) !== startGen) return;
        const mappedMessages = (msgPage?.items || []).map(mapApiMessage);
        const targetResultId = historyRes?.active_result_id ?? activeResultIdHint;
        let hydratedResult = null;
        if (targetResultId) {
          try {
            const rawRes = await m2.getSearchResult(cid, targetResultId, {
              limit: pageSize,
            });
            if (convGenRef.current.get(cid) !== startGen) return;
            hydratedResult = normalizeLiveResult(
              rawRes,
              critRes?.confirmed || critRes?.draft || null
            );
          } catch {
            hydratedResult = null;
          }
        }
        if (convGenRef.current.get(cid) !== startGen) return;
        setConversations((prev) => {
          if (convGenRef.current.get(cid) !== startGen) return prev;
          return prev.map((c) => {
            if (c.id !== cid) return c;
            let nextConv = {
              ...c,
              messages: mappedMessages,
              messagesNextCursor: msgPage?.next_cursor || null,
              liveDraft: critRes?.draft || null,
              partialDraftWarning: restorePartialExtractionWarning(
                critRes?.draft || null,
                mappedMessages,
                c.partialDraftWarning
              ),
              liveConfirmed: critRes?.confirmed || null,
              criteriaVersion:
                critRes?.confirmed?.criteria_version ?? c.criteriaVersion ?? null,
            };
            if (historyRes) {
              nextConv = applyHistoryResponse(nextConv, historyRes);
            }
            if (hydratedResult) {
              nextConv = applyLiveSearchResult(nextConv, hydratedResult, {
                preserveScope: Boolean(historyRes),
                cursorStack: [null],
                pageIndex: 0,
              });
            }
            return nextConv;
          });
        });
      } catch (err) {
        if (
          err?.status !== 401 &&
          activeConvIdRef.current === cid &&
          convGenRef.current.get(cid) === startGen
        ) {
          showToast(getApiErrorMessage(err));
        }
      } finally {
        if (activeConvIdRef.current === cid && convGenRef.current.get(cid) === startGen) {
          setLiveBusy(false);
        }
      }
    },
    [bumpConvGen, showToast]
  );

  const loadLiveConversations = useCallback(async () => {
    try {
      const page = await listConversations({ limit: 20 });
      const items = page?.items || [];
      setConversationsNextCursor(page?.next_cursor || null);
      if (items.length === 0) {
        const blank = createEmptyConversation("새 교원 채용 심사", { isLive: false });
        setConversations([blank]);
        setActiveConvId(blank.id);
        return;
      }
      const mapped = items.map(mapApiConversation);
      setConversations(mapped);
      setActiveConvId(mapped[0].id);
      await hydrateLiveConversation(
        mapped[0].id,
        mapped[0].activeResultId,
        livePageSizeRef.current
      );
    } catch (err) {
      if (err?.status !== 401) {
        showToast(getApiErrorMessage(err));
      }
    }
  }, [hydrateLiveConversation, showToast]);

  const loadLiveConversationsRef = useRef(loadLiveConversations);
  loadLiveConversationsRef.current = loadLiveConversations;

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      clearClientSessionState("로그인 세션이 만료되었습니다. 다시 로그인해 주세요.");
      setAuthStatus("unauthenticated");
    });
    return () => setUnauthorizedHandler(null);
  }, [clearClientSessionState]);

  useEffect(() => {
    let active = true;
    Promise.all([fetchCurrentUser(), fetchSystemStatus()]).then(
      async ([authRes, sysRes]) => {
        if (!active) return;
        setSystemStatus(sysRes);
        if (authRes.status === "authenticated") {
          setCurrentUser(authRes.user);
          setAuthStatus("authenticated");
          await loadLiveConversationsRef.current();
        } else {
          setCurrentUser(null);
          setAuthStatus(authRes.status);
        }
      }
    );
    return () => {
      active = false;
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
  const isContextLocked = activeConv.inputLocked || contextRatio >= CONTEXT_LOCK_RATIO;
  const isContextWarn = !isContextLocked && contextRatio >= CONTEXT_WARN_RATIO;

  const activeResult = activeConv.activeResultId
    ? activeConv.results.find((r) => r.id === activeConv.activeResultId) || null
    : null;

  const pendingCriteriaMsg = !isLiveMode
    ? [...activeConv.messages]
        .reverse()
        .find((m) => m.criteriaDraft && !m.criteriaDraft.confirmed)
    : null;

  const activeStep = isLiveMode
    ? activeConv.liveDraft
      ? 2
      : activeConv.liveResult || activeConv.liveConfirmed
        ? 3
        : 1
    : pendingCriteriaMsg
      ? 2
      : activeConv.basePool
        ? 3
        : 1;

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
    clearClientSessionState("");
    setAuthStatus(systemStatus.live ? "unauthenticated" : "offline");
    showToast("안전하게 로그아웃되었습니다.");
  }

  async function handleLoginSuccess(user) {
    setSessionNotice("");
    setCurrentUser(user);
    setAuthStatus("authenticated");
    showToast(`${user.display_name}님, 환영합니다.`);
    await loadLiveConversations();
  }

  function handleDemoLogin() {
    setSessionNotice("");
    setCurrentUser({
      user_id: "demo-officer",
      display_name: "김담당 주무관",
      isDemo: true,
    });
    setAuthStatus("offline");
    setConversations([createEmptyConversation()]);
    setActiveConvId(null);
    showToast("시연용 샘플 담당자로 접속했습니다.");
  }

  function handleToggleShortlist(itemId) {
    if (isLiveMode) {
      setShortlistIds((prev) => {
        const exists = prev.includes(itemId);
        showToast(
          exists
            ? `지원서 ${itemId} 관심 표시를 해제했습니다.`
            : `지원서 ${itemId}을(를) 관심 후보에 담았습니다.`
        );
        return exists ? prev.filter((id) => id !== itemId) : [...prev, itemId];
      });
      return;
    }
    const target = MOCK_PROFESSORS.find((p) => p.id === itemId);
    setShortlistIds((prev) => {
      const exists = prev.includes(itemId);
      if (exists) {
        if (target) showToast(`${target.name} 교수 관심 표시를 해제했습니다.`);
        return prev.filter((id) => id !== itemId);
      }
      if (target) showToast(`${target.name} 교수를 관심 후보에 담았습니다.`);
      return [...prev, itemId];
    });
  }

  function setRetryForError(convId, label, err, idempotencyKey, run) {
    if (!err?.retryable || activeConvIdRef.current !== convId) return;
    const guidance = getRetryGuidance(err);
    setPendingRetry({
      convId,
      label,
      badge: guidance.badge,
      title: guidance.title,
      detail: guidance.detail,
      message: getApiErrorMessage(err),
      requestId: err?.requestId || null,
      idempotencyKey,
      run,
    });
  }

  async function refreshHistoryAndCriteria(cid, { syncDisplayedActive = false } = {}) {
    bumpConvGen(cid);
    const m2 = getM2Client();
    const [freshCrit, freshHist] = await Promise.all([
      getCriteria(cid).catch(() => null),
      m2.listSearchResults(cid, { limit: 20 }).catch(() => null),
    ]);
    let syncedActiveResult = null;
    if (syncDisplayedActive && freshHist?.active_result_id) {
      try {
        const rawActive = await m2.getSearchResult(cid, freshHist.active_result_id, {
          limit: livePageSizeRef.current,
        });
        syncedActiveResult = normalizeLiveResult(
          rawActive,
          freshCrit?.confirmed || freshCrit?.draft || null
        );
      } catch {
        syncedActiveResult = null;
      }
    }
    setConversations((prev) =>
      prev.map((c) => {
        if (c.id !== cid) return c;
        let next = c;
        if (freshCrit) {
          next = {
            ...next,
            liveDraft: freshCrit.draft || null,
            liveConfirmed: freshCrit.confirmed || null,
            criteriaVersion:
              freshCrit.confirmed?.criteria_version ?? next.criteriaVersion ?? null,
          };
        }
        if (freshHist) {
          next = applyHistoryResponse(next, freshHist);
        }
        if (syncedActiveResult) {
          next = applyLiveSearchResult(next, syncedActiveResult, {
            preserveScope: true,
            cursorStack: [null],
            pageIndex: 0,
          });
        }
        return next;
      })
    );
  }

  async function handleSelectConversation(cid) {
    activeConvIdRef.current = cid;
    setActiveConvId(cid);
    setViewMode("table");
    setSelectedProfId(null);
    setShortlistOnly(false);
    setLiveCriteriaError("");
    setPendingRetry(null);
    if (isLiveMode) {
      setShortlistIds([]);
      const target = conversations.find((c) => c.id === cid);
      if (target?.isLive) {
        await hydrateLiveConversation(cid, target.activeResultId, livePageSize);
      }
    }
  }

  async function handleLoadMoreMessages() {
    if (!activeConv?.isLive || !activeConv.messagesNextCursor || liveBusy) return;
    setLiveBusy(true);
    try {
      const page = await listMessages(activeConv.id, {
        limit: 50,
        cursor: activeConv.messagesNextCursor,
      });
      const more = (page?.items || []).map(mapApiMessage);
      updateActiveConv((c) => {
        const seen = new Set(c.messages.map((m) => m.id));
        return {
          ...c,
          messages: [...c.messages, ...more.filter((m) => !seen.has(m.id))],
          messagesNextCursor: page?.next_cursor || null,
        };
      });
    } catch (err) {
      if (err?.status !== 401) showToast(getApiErrorMessage(err));
    } finally {
      setLiveBusy(false);
    }
  }

  async function handleLoadMoreConversations() {
    if (!conversationsNextCursor || loadingMoreConvs) return;
    setLoadingMoreConvs(true);
    try {
      const page = await listConversations({
        limit: 20,
        cursor: conversationsNextCursor,
      });
      const more = (page?.items || []).map(mapApiConversation);
      setConversationsNextCursor(page?.next_cursor || null);
      setConversations((prev) => {
        const existing = new Set(prev.map((c) => c.id));
        return [...prev, ...more.filter((m) => !existing.has(m.id))];
      });
    } catch (err) {
      if (err?.status !== 401) showToast(getApiErrorMessage(err));
    } finally {
      setLoadingMoreConvs(false);
    }
  }

  async function handleNewChat(explicitKey = null) {
    if (!isLiveMode) {
      const next = createEmptyConversation(`새 교원 채용 심사 ${conversations.length + 1}`);
      setConversations((prev) => [next, ...prev]);
      setActiveConvId(next.id);
      setViewMode("table");
      setSelectedProfId(null);
      setShortlistOnly(false);
      showToast("새 채용 심사를 시작했습니다.");
      return;
    }

    if (liveBusy || newChatInFlightRef.current) return;
    newChatInFlightRef.current = true;
    const idemKey = explicitKey || createIdempotencyKey();
    setLiveBusy(true);
    setPendingRetry(null);
    try {
      const created = await createConversation({
        title: `새 교원 채용 심사 ${conversations.length + 1}`,
        idempotencyKey: idemKey,
      });
      const mapped = mapApiConversation(created);
      setConversations((prev) => [mapped, ...prev.filter((c) => c.isLive)]);
      setActiveConvId(mapped.id);
      setShortlistIds([]);
      setShortlistOnly(false);
      setViewMode("table");
      setSelectedProfId(null);
      setLiveCriteriaError("");
      showToast("새 채용 심사 대화를 생성했습니다.");
    } catch (err) {
      if (err?.status !== 401) {
        const msg = getApiErrorMessage(err);
        showToast(msg);
        if (err?.retryable) {
          const guidance = getRetryGuidance(err);
          setPendingRetry({
            convId: activeConvIdRef.current,
            label: "새 심사 대화 생성",
            badge: guidance.badge,
            title: guidance.title,
            detail: guidance.detail,
            message: msg,
            idempotencyKey: idemKey,
            run: () => handleNewChat(idemKey),
          });
        }
      }
    } finally {
      newChatInFlightRef.current = false;
      setLiveBusy(false);
    }
  }

  async function ensureLiveConversationId(titleHint, convCreateKey = null) {
    if (activeConv?.isLive) return activeConv.id;
    const created = await createConversation({
      title: (titleHint || "새 교원 채용 심사").slice(0, 40),
      idempotencyKey: convCreateKey || undefined,
    });
    const mapped = mapApiConversation(created);
    setConversations((prev) => [mapped, ...prev.filter((c) => c.isLive)]);
    setActiveConvId(mapped.id);
    return mapped.id;
  }

  async function executeLiveSendPrompt(
    text,
    asOfVal,
    { messageKey = null, convKey = null, resolvedCid = null } = {}
  ) {
    const idemKey = messageKey || createIdempotencyKey();
    const createKey = convKey || createIdempotencyKey();
    let cid = resolvedCid;
    if (cid) bumpConvGen(cid);
    setLiveBusy(true);
    setLiveCriteriaError("");
    setPendingRetry(null);
    try {
      if (!cid) {
        cid = await ensureLiveConversationId(text, createKey);
        bumpConvGen(cid);
      }
      const res = await sendMessage(cid, {
        content: text,
        asOf: asOfVal || null,
        idempotencyKey: idemKey,
      });
      const userMsg = {
        id: res.user_message_id,
        role: "user",
        text: res.content,
        time: formatIsoTime(res.created_at),
      };
      const added = [userMsg];
      if (res.assistant_message_id) {
        added.push({
          id: res.assistant_message_id,
          role: "assistant",
          source: res.source ?? "ai",
          intent: res.intent ?? null,
          text: res.assistant_content || (res.draft
            ? "요청하신 내용에서 채용 조건 초안을 추출했습니다. 2단계 조건 카드에서 확인·수정한 뒤 확정해 주세요."
            : "메시지가 저장되었습니다."),
          time: formatIsoTime(res.created_at),
        });
      }
      setConversations((prev) =>
        prev.map((c) => {
          if (c.id !== cid) return c;
          const nextDraft = res.draft ?? c.liveDraft;
          const nextPartialWarning = res.draft
            ? extractPartialExtractionWarning(res.draft, res.assistant_content)
            : c.partialDraftWarning;
          return {
            ...c,
            updatedAt: nowTime(),
            liveDraft: nextDraft,
            partialDraftWarning: nextPartialWarning,
            messages: [...c.messages, ...added],
          };
        })
      );
      if (activeConvIdRef.current === cid) {
        setInputText("");
        if (res.draft) {
          showToast("채용 조건 초안이 준비되었습니다. 2단계에서 확인해 주세요.");
        } else {
          showToast("메시지를 저장했습니다.");
        }
      }
    } catch (err) {
      if (err?.status !== 401 && (!cid || activeConvIdRef.current === cid)) {
        const msg = getApiErrorMessage(err);
        showToast(msg);
        if (err?.retryable) {
          const capturedCid = cid;
          setRetryForError(capturedCid || activeConvIdRef.current, "질문 전송", err, idemKey, () =>
            executeLiveSendPrompt(text, asOfVal, {
              messageKey: idemKey,
              convKey: createKey,
              resolvedCid: capturedCid,
            })
          );
        }
      }
    } finally {
      setLiveBusy(false);
    }
  }

  async function handleLiveSaveCriteria(editedDraft, explicitKey = null) {
    if (!activeConv?.isLive || !activeConv.liveDraft) return;
    const cid = activeConv.id;
    const payload = buildEditPayload(activeConv.liveDraft, editedDraft);
    if (!payload) return;
    bumpConvGen(cid);
    const idemKey = explicitKey || createIdempotencyKey();
    setLiveBusy(true);
    setLiveCriteriaError("");
    setPendingRetry(null);
    try {
      const updated = await editCriteria(cid, {
        payload,
        idempotencyKey: idemKey,
      });
      setConversations((prev) =>
        prev.map((c) => (c.id === cid ? { ...c, liveDraft: updated } : c))
      );
      if (activeConvIdRef.current === cid) {
        showToast(`조건 초안이 버전 ${updated.revision}(으)로 저장되었습니다.`);
      }
    } catch (err) {
      if (err?.status === 401) return;
      const msg = getApiErrorMessage(err);
      if (activeConvIdRef.current === cid) setLiveCriteriaError(msg);
      if (err?.code === "STALE_VERSION") {
        const fresh = await getCriteria(cid).catch(() => null);
        if (fresh) {
          setConversations((prev) =>
            prev.map((c) =>
              c.id === cid
                ? {
                    ...c,
                    liveDraft: fresh.draft || null,
                    liveConfirmed: fresh.confirmed || null,
                  }
                : c
            )
          );
        }
      } else {
        setRetryForError(cid, "조건 수정 저장", err, idemKey, () =>
          handleLiveSaveCriteria(editedDraft, idemKey)
        );
      }
    } finally {
      setLiveBusy(false);
    }
  }

  async function handleLiveCancelCriteria(explicitKey = null) {
    if (!activeConv?.isLive || !activeConv.liveDraft) return;
    const cid = activeConv.id;
    const { draft_id: draftId, revision } = activeConv.liveDraft;
    bumpConvGen(cid);
    const idemKey =
      typeof explicitKey === "string" && explicitKey
        ? explicitKey
        : createIdempotencyKey();
    setLiveBusy(true);
    setLiveCriteriaError("");
    setPendingRetry(null);
    try {
      await cancelCriteria(cid, {
        draftId,
        revision,
        idempotencyKey: idemKey,
      });
      setConversations((prev) =>
        prev.map((c) => (c.id === cid ? applyCancelCriteriaDraft(c) : c))
      );
      if (activeConvIdRef.current === cid) {
        showToast("조건 초안을 취소했습니다. 기존 후보군과 결과 이력은 유지됩니다.");
      }
    } catch (err) {
      if (err?.status === 401) return;
      const msg = getApiErrorMessage(err);
      if (activeConvIdRef.current === cid) setLiveCriteriaError(msg);
      if (err?.code === "STALE_VERSION") {
        const fresh = await getCriteria(cid).catch(() => null);
        if (fresh) {
          setConversations((prev) =>
            prev.map((c) =>
              c.id === cid
                ? {
                    ...c,
                    liveDraft: fresh.draft || null,
                    liveConfirmed: fresh.confirmed || null,
                  }
                : c
            )
          );
        }
      } else {
        setRetryForError(cid, "초안 취소", err, idemKey, () =>
          handleLiveCancelCriteria(idemKey)
        );
      }
    } finally {
      setLiveBusy(false);
    }
  }

  async function executeLiveSearchOnly(
    cid,
    criteriaVersion,
    criteriaObj,
    { scope = createInitialScope(), limit = null, explicitKey = null } = {}
  ) {
    const m2 = getM2Client();
    bumpConvGen(cid);
    const searchKey = explicitKey || createIdempotencyKey();
    const reqLimit = limit ?? livePageSize;
    setLiveBusy(true);
    setLiveCriteriaError("");
    setPendingRetry(null);
    try {
      const rawResult = await m2.runSearch(cid, {
        criteriaVersion,
        scope,
        limit: reqLimit,
        idempotencyKey: searchKey,
      });
      const normalized = normalizeLiveResult(rawResult, criteriaObj);
      const refreshedHistory = await m2
        .listSearchResults(cid, { limit: 20 })
        .catch(() => null);
      setConversations((prev) =>
        prev.map((c) => {
          if (c.id !== cid) return c;
          let updated = applyLiveSearchResult(c, normalized, {
            isNewSearch: true,
            cursorStack: [null],
            pageIndex: 0,
          });
          if (refreshedHistory) {
            updated = applyHistoryResponse(updated, refreshedHistory);
            updated = applyLiveSearchResult(updated, normalized, {
              preserveScope: true,
              cursorStack: [null],
              pageIndex: 0,
            });
          }
          return {
            ...updated,
            messages: [
              ...c.messages,
              {
                id: `res-${normalized.resultId}-${Date.now()}`,
                role: "assistant",
                source: normalized.source,
                intent: normalized.intent || "search",
                text: `${normalized.label} (확정 조건 v${normalized.criteriaVersion}) 검색을 완료했습니다. 전체 ${normalized.totalCount}건이 확인되었습니다.`,
                time: nowTime(),
              },
            ],
          };
        })
      );
      if (activeConvIdRef.current === cid) {
        setSelectedProfId(null);
        showToast(`검색 완료: 총 ${normalized.totalCount}건이 확인되었습니다.`);
      }
    } catch (err) {
      if (err?.status === 401) return;
      const msg = getApiErrorMessage(err);
      if (err?.code === "STALE_VERSION" || err?.status === 404) {
        await refreshHistoryAndCriteria(cid);
      }
      if (activeConvIdRef.current === cid) {
        const reqSuffix = err?.requestId ? ` (요청 ID: ${err.requestId})` : "";
        setLiveCriteriaError(`${msg}${reqSuffix}`);
        showToast(msg);
        setRetryForError(cid, "검색 실행", err, searchKey, () =>
          executeLiveSearchOnly(cid, criteriaVersion, criteriaObj, {
            scope,
            limit: reqLimit,
            explicitKey: searchKey,
          })
        );
      }
    } finally {
      setLiveBusy(false);
    }
  }

  async function handleLiveConfirmAndSearch(
    editedDraft,
    { cid: explicitCid = null, baseDraft = null, scope = null, editKey = null, confirmKey = null } = {}
  ) {
    const cid = explicitCid || (activeConv?.isLive ? activeConv.id : null);
    let latestDraft = baseDraft || activeConv?.liveDraft || null;
    if (!cid || !latestDraft || confirmInFlightRef.current) return;

    confirmInFlightRef.current = true;
    bumpConvGen(cid);
    const m2 = getM2Client();
    const usedEditKey = editKey || createIdempotencyKey();
    const usedConfirmKey = confirmKey || createIdempotencyKey();
    const targetScope = scope || createInitialScope();
    const shouldSendScope =
      m2.mode === "mock" || targetScope.type !== "initial";
    setLiveBusy(true);
    setLiveCriteriaError("");
    setPendingRetry(null);
    try {
      const editPayload = buildEditPayload(latestDraft, editedDraft);
      if (editPayload) {
        latestDraft = await editCriteria(cid, {
          payload: editPayload,
          idempotencyKey: usedEditKey,
        });
        setConversations((prev) =>
          prev.map((c) => (c.id === cid ? { ...c, liveDraft: latestDraft } : c))
        );
      }
      const confirmed = await m2.confirmCriteria(cid, {
        draftId: latestDraft.draft_id,
        revision: latestDraft.revision,
        scope: shouldSendScope ? targetScope : null,
        idempotencyKey: usedConfirmKey,
        criteriaSnapshot: latestDraft,
      });
      const confirmedScope = confirmed.scope || targetScope;
      const confirmedObj = {
        ...latestDraft,
        criteria_version: confirmed.criteria_version,
        scope: confirmedScope,
      };
      setConversations((prev) =>
        prev.map((c) =>
          c.id === cid
            ? {
                ...c,
                liveDraft: null,
                partialDraftWarning: null,
                liveConfirmed: confirmedObj,
                criteriaVersion: confirmed.criteria_version,
                candidateVersion: confirmed.candidate_version ?? c.candidateVersion,
                pendingSearch: confirmed.search_required
                  ? {
                      criteria_version: confirmed.criteria_version,
                      scope: confirmedScope,
                      limit: livePageSize,
                    }
                  : null,
              }
            : c
        )
      );
      confirmInFlightRef.current = false;
      setLiveBusy(false);
      if (confirmed.search_required) {
        await executeLiveSearchOnly(cid, confirmed.criteria_version, confirmedObj, {
          scope: confirmedScope,
        });
      }
    } catch (err) {
      confirmInFlightRef.current = false;
      setLiveBusy(false);
      if (err?.status === 401) return;
      const msg = getApiErrorMessage(err);
      if (activeConvIdRef.current === cid) setLiveCriteriaError(msg);
      if (err?.code === "STALE_VERSION") {
        await refreshHistoryAndCriteria(cid);
      } else {
        const capturedDraft = latestDraft;
        setRetryForError(cid, "조건 확정", err, usedConfirmKey, () =>
          handleLiveConfirmAndSearch(editedDraft, {
            cid,
            baseDraft: capturedDraft,
            scope: targetScope,
            editKey: usedEditKey,
            confirmKey: usedConfirmKey,
          })
        );
      }
    }
  }

  async function handleLivePageFetch(
    nextCursor,
    nextPageIndex,
    nextStack,
    pageSizeOverride = null,
    targetResultIdOverride = null,
    { isTabSwitch = false, isReadOnlyView = false } = {}
  ) {
    const cid = activeConv?.isLive ? activeConv.id : null;
    const targetResultId = targetResultIdOverride || activeConv?.liveResult?.resultId;
    if (!cid || !targetResultId) return;
    bumpConvGen(cid);
    const m2 = getM2Client();
    const limit = pageSizeOverride ?? livePageSize;
    const reqSeq = (resultFetchSeqRef.current.get(cid) || 0) + 1;
    resultFetchSeqRef.current.set(cid, reqSeq);
    const linkedCriteria = getCriteriaForResult(activeConv, targetResultId);
    const effectiveReadOnly =
      isReadOnlyView ||
      isReadOnlyHistoryEntry(
        { candidateVersion: activeConv?.liveResult?.candidateVersion },
        activeConv?.candidateVersion
      );
    setLiveBusy(true);
    try {
      const raw = await m2.getSearchResult(cid, targetResultId, {
        limit,
        cursor: nextCursor,
      });
      if (resultFetchSeqRef.current.get(cid) !== reqSeq) return;
      const normalized = normalizeLiveResult(raw, linkedCriteria);
      setConversations((prev) =>
        prev.map((c) =>
          c.id === cid
            ? applyLiveSearchResult(c, normalized, {
                isPageFetch: !isTabSwitch,
                isReadOnlyView: effectiveReadOnly,
                preserveScope: isTabSwitch,
                cursorStack: nextStack,
                pageIndex: nextPageIndex,
              })
            : c
        )
      );
      if (activeConvIdRef.current === cid) {
        setSelectedProfId(null);
      }
    } catch (err) {
      if (err?.status === 404) {
        await refreshHistoryAndCriteria(cid);
      }
      if (err?.status !== 401 && activeConvIdRef.current === cid) {
        showToast(getApiErrorMessage(err));
      }
    } finally {
      setLiveBusy(false);
    }
  }

  async function handleLoadMoreHistory() {
    if (
      !activeConv?.isLive ||
      !activeConv.historyNextCursor ||
      loadingMoreHistory ||
      historyLoadInFlightRef.current
    ) {
      return;
    }
    const cid = activeConv.id;
    const cursor = activeConv.historyNextCursor;
    bumpConvGen(cid);
    const m2 = getM2Client();
    historyLoadInFlightRef.current = true;
    setLoadingMoreHistory(true);
    try {
      const moreHistory = await m2.listSearchResults(cid, {
        limit: 20,
        cursor,
      });
      setConversations((prev) =>
        prev.map((c) =>
          c.id === cid
            ? applyHistoryResponse(c, moreHistory, { append: true })
            : c
        )
      );
    } catch (err) {
      if (err?.status !== 401 && activeConvIdRef.current === cid) {
        showToast(getApiErrorMessage(err));
      }
    } finally {
      historyLoadInFlightRef.current = false;
      setLoadingMoreHistory(false);
    }
  }

  async function handleSelectLiveResultTab(resultId, explicitKey = null) {
    if (!activeConv?.isLive || !resultId || liveBusy) return false;
    const cid = activeConv.id;
    const m2 = getM2Client();
    bumpConvGen(cid);
    const reqSeq = (resultFetchSeqRef.current.get(cid) || 0) + 1;
    resultFetchSeqRef.current.set(cid, reqSeq);
    const idemKey = explicitKey || createIdempotencyKey();
    const linkedCriteria = getCriteriaForResult(activeConv, resultId);

    setLiveBusy(true);
    setPendingRetry(null);
    try {
      const { isReadOnlyView, rawResult, selectionState } = await performTabSelection({
        m2Client: m2,
        cid,
        conv: activeConv,
        resultId,
        limit: livePageSize,
        idempotencyKey: idemKey,
      });
      if (resultFetchSeqRef.current.get(cid) !== reqSeq) return false;

      const normalized = normalizeLiveResult(rawResult, linkedCriteria);
      setConversations((prev) =>
        prev.map((c) => {
          if (c.id !== cid) return c;
          if (isReadOnlyView) {
            return applyLiveSearchResult(c, normalized, {
              isReadOnlyView: true,
              cursorStack: [null],
              pageIndex: 0,
            });
          }
          let next = applyLiveSearchResult(c, normalized, {
            preserveScope: true,
            cursorStack: [null],
            pageIndex: 0,
          });
          if (selectionState) {
            next = applySelectionState(next, selectionState);
          }
          return next;
        })
      );
      if (activeConvIdRef.current === cid) {
        setSelectedProfId(null);
      }
      return true;
    } catch (err) {
      if (err?.status === 401) return false;
      if (err?.code === "STALE_VERSION" || err?.status === 404) {
        await refreshHistoryAndCriteria(cid, { syncDisplayedActive: true });
      }
      if (activeConvIdRef.current === cid) {
        showToast(getApiErrorMessage(err));
        setRetryForError(cid, "결과 탭 선택", err, idemKey, () =>
          handleSelectLiveResultTab(resultId, idemKey)
        );
      }
      return false;
    } finally {
      setLiveBusy(false);
    }
  }

  async function handleResetLiveToBasePool(explicitKey = null) {
    if (!activeConv?.isLive || !activeConv.rootResultId || liveBusy) return;
    const cid = activeConv.id;
    const safeKey =
      typeof explicitKey === "string" && explicitKey ? explicitKey : null;
    const ok = await handleSelectLiveResultTab(activeConv.rootResultId, safeKey);
    if (ok && activeConvIdRef.current === cid) {
      showToast("1차 기본 후보로 돌아갔습니다. 기존 결과 이력은 그대로 유지됩니다.");
    }
  }

  function handleLiveNextPage() {
    const nextCursor = activeConv.liveResult?.nextCursor;
    if (!nextCursor) return;
    const nextIdx = activeConv.livePageIndex + 1;
    const nextStack = [...activeConv.liveCursorStack.slice(0, nextIdx), nextCursor];
    handleLivePageFetch(nextCursor, nextIdx, nextStack);
  }

  function handleLivePrevPage() {
    if (activeConv.livePageIndex <= 0) return;
    const prevIdx = activeConv.livePageIndex - 1;
    const prevCursor = activeConv.liveCursorStack[prevIdx] ?? null;
    handleLivePageFetch(prevCursor, prevIdx, activeConv.liveCursorStack);
  }

  function handleLivePageSizeChange(newSize) {
    setLivePageSize(newSize);
    if (activeConv?.liveResult) {
      handleLivePageFetch(null, 0, [null], newSize);
    }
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
      results: [],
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

  function handleCancelOfflineCriteria(messageId) {
    updateActiveConv((conv) => ({
      ...conv,
      messages: conv.messages.map((m) =>
        m.id === messageId ? { ...m, criteriaDraft: null } : m
      ),
    }));
    showToast("조건 초안을 취소했습니다. 기존 후보 목록은 유지됩니다.");
  }

  function sendPrompt(rawText) {
    const text = rawText.trim();
    if (!text || isContextLocked || liveBusy) return;

    if (isLiveMode) {
      executeLiveSendPrompt(text, asOfDate);
      return;
    }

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
      const nextActiveResultId = nextResultEntry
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
    setShortlistOnly(false);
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
          sessionNotice={sessionNotice}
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
  const quickButtons = isLiveMode ? LIVE_M1_QUICK_PROMPTS : QUICK_CONDITIONS;
  const hasPendingCriteria = isLiveMode
    ? Boolean(activeConv.liveDraft)
    : Boolean(pendingCriteriaMsg);
  const workspaceBadgeCount = isLiveMode
    ? activeConv.liveResult?.totalCount ?? null
    : scopeRows.length;

  function handleFocusCriteria() {
    setMobilePane("workspace");
    requestAnimationFrame(() => {
      if (workspacePaneRef.current) {
        workspacePaneRef.current.scrollTo({ top: 0, behavior: "smooth" });
      }
      if (window.innerWidth <= 1080) {
        criteriaSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    });
  }

  function handleFocusWorkspace() {
    setMobilePane("workspace");
    requestAnimationFrame(() => {
      if (workspacePaneRef.current) {
        workspacePaneRef.current.scrollTo({ top: 0, behavior: "smooth" });
      }
    });
  }

  return (
    <div className="app-shell">
      <TopBar
        currentUser={currentUser}
        isLiveMode={isLiveMode}
        busy={liveBusy}
        onLogout={handleLogout}
        conversations={conversations}
        activeConv={activeConv}
        onSelectConv={handleSelectConversation}
        onNewChat={() => handleNewChat()}
        hasMoreConversations={isLiveMode && Boolean(conversationsNextCursor)}
        loadingMoreConversations={loadingMoreConvs}
        onLoadMoreConversations={handleLoadMoreConversations}
        contextRatio={contextRatio}
        isContextWarn={isContextWarn}
        isContextLocked={isContextLocked}
        onSimulateContextFull={isLiveMode ? null : handleSimulateContextFull}
        onOpenDocView={() => {
          setViewMode("doc");
          setMobilePane("workspace");
        }}
        textScale={textScale}
        onChangeTextScale={handleScaleChange}
        onOpenHelp={() => setHelpOpen(true)}
        systemStatus={systemStatus}
      />

      <nav className="step-bar-wrap" aria-label="심사 진행 단계">
        <div className="step-bar">
          <div className={`step-item ${activeStep === 1 ? "active" : "done"}`}>
            <span className="step-num">{activeStep > 1 ? "✓" : "1"}</span>
            <span>채용 기준 대화 입력</span>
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
            <span>후보 검토 및 근거 확인</span>
          </div>
        </div>
      </nav>

      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,.docx,.doc,.hwp,.txt,.md"
        style={{ display: "none" }}
        onChange={handleFileChange}
      />

      <main id="main-content" tabIndex={-1} className="split-main">
        <div className="mobile-pane-tabs" role="tablist" aria-label="화면 영역 전환">
          <button
            type="button"
            role="tab"
            aria-selected={mobilePane === "chat"}
            className={`mobile-pane-tab ${mobilePane === "chat" ? "active" : ""}`}
            onClick={() => setMobilePane("chat")}
          >
            AI 챗봇 ({activeConv.messages.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mobilePane === "workspace"}
            className={`mobile-pane-tab ${mobilePane === "workspace" ? "active" : ""}`}
            onClick={() => setMobilePane("workspace")}
          >
            조건·후보 결과
            {hasPendingCriteria ? (
              <span className="mobile-tab-dot" aria-label="검토할 조건 초안 있음" />
            ) : workspaceBadgeCount !== null ? (
              ` (${workspaceBadgeCount})`
            ) : null}
          </button>
        </div>

        <div className="chatbot-split-shell">
          <div className={`split-chat-col ${mobilePane === "chat" ? "mobile-active" : ""}`}>
            <ChatbotPanel
              isLiveMode={isLiveMode}
              activeConv={activeConv}
              activeResult={activeResult}
              scopeCount={scopeRows.length}
              inputText={inputText}
              onChangeInputText={setInputText}
              onSendPrompt={sendPrompt}
              asOfDate={asOfDate}
              onChangeAsOfDate={setAsOfDate}
              quickButtons={quickButtons}
              isContextLocked={isContextLocked}
              liveBusy={liveBusy}
              hasPendingCriteria={hasPendingCriteria}
              onFocusCriteria={handleFocusCriteria}
              onFocusWorkspace={handleFocusWorkspace}
              onLoadMoreMessages={handleLoadMoreMessages}
              onRequestFileUpload={() => fileInputRef.current?.click()}
              onUploadSampleDoc={() =>
                handleDocumentUpload("2026_상반기_AI학부_전임교원_채용공고.pdf")
              }
              onRemoveDocument={handleRemoveDocument}
              isDraggingFile={isDraggingFile}
              onDragOverFile={(e) => {
                e.preventDefault();
                setIsDraggingFile(true);
              }}
              onDragLeaveFile={() => setIsDraggingFile(false)}
              onDropFile={handleDropFile}
            />
          </div>

          <div
            ref={workspacePaneRef}
            className={`split-workspace-col ${
              mobilePane === "workspace" ? "mobile-active" : ""
            }`}
          >
            {activeConv.summaryNote && (
              <div className="continued-banner">
                <strong>이전 심사에서 이어받은 화면입니다</strong>
                <span>{activeConv.summaryNote}</span>
              </div>
            )}

            {pendingRetry && (!pendingRetry.convId || pendingRetry.convId === activeConv.id) && (
              <div className="retry-banner" role="alert">
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "4px", flexWrap: "wrap" }}>
                    {pendingRetry.badge && (
                      <span className="retry-status-badge">{pendingRetry.badge}</span>
                    )}
                    <strong style={{ marginBottom: 0 }}>
                      {pendingRetry.label}: {pendingRetry.title || "일시적인 오류가 발생했습니다"}
                    </strong>
                  </div>
                  <span>{pendingRetry.message}</span>
                  {pendingRetry.detail && (
                    <div className="retry-detail-note">
                      {pendingRetry.detail}
                      {pendingRetry.requestId ? ` (요청 ID: ${pendingRetry.requestId})` : ""}
                    </div>
                  )}
                </div>
                <div style={{ display: "flex", gap: "8px" }}>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => setPendingRetry(null)}
                  >
                    닫기
                  </button>
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={liveBusy}
                    onClick={() => pendingRetry.run()}
                  >
                    같은 요청으로 다시 시도
                  </button>
                </div>
              </div>
            )}

            {isContextLocked && (
              <div className="lock-banner" role="alert">
                {isLiveMode ? (
                  <>
                    <div>
                      <strong>현재 심사 대화 입력이 잠겨 있습니다</strong>
                      <span>
                        새 심사 대화를 생성해 이어서 검색해 주세요. (16K 대화 요약 자동 복원은 M3
                        A-08에서 연동됩니다.)
                      </span>
                    </div>
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={liveBusy}
                      onClick={() => handleNewChat()}
                    >
                      + 새 심사 시작하기
                    </button>
                  </>
                ) : (
                  <>
                    <div>
                      <strong>현재 심사 대화 용량이 가득 찼습니다</strong>
                      <span>
                        지금까지 확정한 채용 조건과 후보 목록을 그대로 정리해 새 화면에서 이어서
                        검색할 수 있습니다.
                      </span>
                    </div>
                    <button
                      type="button"
                      className="btn-primary"
                      onClick={handleContinueInNewChat}
                    >
                      내용 정리 후 새 화면에서 이어가기
                    </button>
                  </>
                )}
              </div>
            )}

            {isLiveMode && activeConv.liveConfirmed && (
              <div className="active-cond-strip">
                <strong style={{ color: "#003675", fontWeight: 700 }}>
                  확정 조건 v{activeConv.liveConfirmed.criteria_version}
                  {activeConv.candidateVersion != null
                    ? ` · 기본 후보군 v${activeConv.candidateVersion}`
                    : " · 후보군 생성 전"}{" "}
                  (기준일 {activeConv.liveConfirmed.as_of}):
                </strong>
                <span className="active-cond-tag">
                  {formatGroupLabel(activeConv.liveConfirmed.required)}
                </span>
                {(!activeConv.liveResult ||
                  activeConv.liveResult.criteriaVersion !==
                    activeConv.liveConfirmed.criteria_version) && (
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={liveBusy}
                    onClick={() =>
                      executeLiveSearchOnly(
                        activeConv.id,
                        activeConv.liveConfirmed.criteria_version,
                        activeConv.liveConfirmed,
                        {
                          scope:
                            activeConv.pendingSearch?.criteria_version ===
                            activeConv.liveConfirmed.criteria_version
                              ? activeConv.pendingSearch.scope
                              : activeConv.liveConfirmed.scope || createInitialScope(),
                        }
                      )
                    }
                  >
                    확정 조건 v{activeConv.liveConfirmed.criteria_version}으로 검색 실행하기
                  </button>
                )}
              </div>
            )}

            {!isLiveMode && activeMandatoryList.length > 0 && (
              <div className="active-cond-strip">
                <strong style={{ color: "#003675", fontWeight: 700 }}>확정된 필수 조건:</strong>
                {activeMandatoryList.map((c) => (
                  <span key={c.id} className="active-cond-tag">
                    {c.label}
                  </span>
                ))}
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ marginLeft: "auto" }}
                  disabled={isContextLocked}
                  onClick={() => sendPrompt("필수 조건 변경하고 싶어")}
                >
                  필수 조건 변경
                </button>
              </div>
            )}

            {isLiveMode && activeConv.liveDraft && (
              <div ref={criteriaSectionRef}>
                <CriteriaCard
                  key={`${activeConv.liveDraft.draft_id}-${activeConv.liveDraft.revision}`}
                  criteria={activeConv.liveDraft}
                  hasExistingPool={Boolean(activeConv.candidateVersion != null || activeConv.liveResult)}
                  scopeOptions={buildConfirmScopeOptions(activeConv)}
                  partialWarning={getActivePartialWarning(activeConv)}
                  busy={liveBusy}
                  errorMessage={liveCriteriaError}
                  onSaveEdit={handleLiveSaveCriteria}
                  onCancel={() => handleLiveCancelCriteria()}
                  onConfirm={handleLiveConfirmAndSearch}
                />
              </div>
            )}

            {!isLiveMode && pendingCriteriaMsg && (
              <div ref={criteriaSectionRef}>
                <CriteriaCard
                  key={pendingCriteriaMsg.id}
                  criteria={pendingCriteriaMsg.criteriaDraft}
                  hasExistingPool={Boolean(activeConv.basePool)}
                  onCancel={() => handleCancelOfflineCriteria(pendingCriteriaMsg.id)}
                  onConfirm={(confirmed) =>
                    handleConfirmCriteria(pendingCriteriaMsg.id, confirmed)
                  }
                  onOpenDocCompare={activeConv.uploadedDoc ? () => setViewMode("doc") : null}
                />
              </div>
            )}

            <CandidateWorkspace
              key={activeConv.id}
              isLiveMode={isLiveMode}
              liveResult={activeConv.liveResult}
              liveResults={activeConv.liveResults}
              liveCandidateVersion={activeConv.candidateVersion}
              liveRootResultId={activeConv.rootResultId}
              liveActiveResultId={activeConv.activeResultId}
              liveNextSearchScope={activeConv.nextSearchScope}
              livePendingSearch={activeConv.pendingSearch}
              liveConfirmed={activeConv.liveConfirmed}
              livePageNumber={activeConv.livePageIndex + 1}
              livePageSize={livePageSize}
              liveHasPrevPage={activeConv.livePageIndex > 0}
              liveHasNextPage={Boolean(activeConv.liveResult?.nextCursor)}
              livePagingLoading={liveBusy}
              liveHasMoreHistory={Boolean(activeConv.historyNextCursor)}
              liveLoadingMoreHistory={loadingMoreHistory}
              onLivePrevPage={handleLivePrevPage}
              onLiveNextPage={handleLiveNextPage}
              onLivePageSizeChange={handleLivePageSizeChange}
              onSelectLiveResultTab={handleSelectLiveResultTab}
              onResetLiveToBasePool={() => handleResetLiveToBasePool()}
              onLoadMoreHistory={handleLoadMoreHistory}
              onRunPendingSearch={(pending) =>
                executeLiveSearchOnly(
                  activeConv.id,
                  pending.criteria_version,
                  activeConv.liveConfirmed,
                  { scope: pending.scope, limit: pending.limit }
                )
              }
              onRunConfirmedSearch={
                isLiveMode && activeConv.liveConfirmed
                  ? () =>
                      executeLiveSearchOnly(
                        activeConv.id,
                        activeConv.liveConfirmed.criteria_version,
                        activeConv.liveConfirmed,
                        {
                          scope:
                            activeConv.pendingSearch?.criteria_version ===
                            activeConv.liveConfirmed.criteria_version
                              ? activeConv.pendingSearch.scope
                              : activeConv.liveConfirmed.scope || createInitialScope(),
                        }
                      )
                  : null
              }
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

            <footer className="portal-footer-notice">
              AI는 채용 조건에 맞는 후보 검색과 근거 정리만 돕고, 최종 적격·채용 판단은 담당자가
              직접 결정합니다.
            </footer>
          </div>
        </div>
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
