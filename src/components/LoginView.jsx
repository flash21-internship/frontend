import { useEffect, useState } from "react";
import { loginUser } from "../services/api.js";

const SCALE_OPTIONS = [
  { id: "normal", label: "보통" },
  { id: "large", label: "크게" },
  { id: "xlarge", label: "아주 크게" },
];

export default function LoginView({
  authStatus,
  sessionNotice = "",
  textScale,
  onChangeTextScale,
  onOpenHelp,
  onLoginSuccess,
  onDemoLogin,
}) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [retryCountdown, setRetryCountdown] = useState(0);
  const [serverOffline, setServerOffline] = useState(authStatus === "offline");

  useEffect(() => {
    if (authStatus === "offline") setServerOffline(true);
  }, [authStatus]);

  useEffect(() => {
    if (retryCountdown <= 0) return undefined;
    const timer = setInterval(() => {
      setRetryCountdown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [retryCountdown]);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!username.trim() || !password || submitting || retryCountdown > 0) return;

    setSubmitting(true);
    setErrorMsg("");

    const res = await loginUser({ username: username.trim(), password });
    setSubmitting(false);

    if (res.ok) {
      setPassword("");
      onLoginSuccess(res.user);
      return;
    }

    setErrorMsg(res.message);
    if (res.code === "LOGIN_LIMITED" && res.retryAfter) {
      setRetryCountdown(res.retryAfter);
    }
    if (res.code === "UNAVAILABLE") {
      setServerOffline(true);
    } else {
      setServerOffline(false);
    }
  }

  return (
    <div className="login-page">
      <a href="#login-main" className="skip-link">
        로그인 본문 바로가기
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

            <button type="button" className="help-trigger-btn" onClick={onOpenHelp}>
              이용 안내
            </button>
          </div>
        </div>
      </div>

      <main id="login-main" tabIndex={-1} className="login-main">
        <section className="login-card" aria-labelledby="login-heading">
          <div className="login-brand-row">
            <span className="gov-emblem" aria-hidden="true">
              교
            </span>
            <div>
              <h1 id="login-heading" className="login-title">
                교수 채용 후보 검색 로그인
              </h1>
              <p className="login-sub">
                교무처·채용 심사 담당자 전용 시스템입니다.
              </p>
            </div>
          </div>

          {(errorMsg || sessionNotice) && (
            <div className="login-alert" role="alert">
              <div>{errorMsg || sessionNotice}</div>
              {retryCountdown > 0 && (
                <div style={{ marginTop: "4px", fontWeight: 700 }}>
                  {retryCountdown}초 후 다시 시도할 수 있습니다.
                </div>
              )}
            </div>
          )}

          <form className="login-form" onSubmit={handleSubmit} noValidate>
            <div className="login-field">
              <label htmlFor="login-username" className="login-label">
                아이디
              </label>
              <input
                id="login-username"
                name="username"
                type="text"
                autoComplete="username"
                maxLength={128}
                required
                className="login-input"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="관리자에게 발급받은 아이디 입력"
                disabled={submitting || retryCountdown > 0}
              />
            </div>

            <div className="login-field">
              <label htmlFor="login-password" className="login-label">
                비밀번호
              </label>
              <input
                id="login-password"
                name="password"
                type="password"
                autoComplete="current-password"
                maxLength={1024}
                required
                className="login-input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="비밀번호 입력"
                disabled={submitting || retryCountdown > 0}
              />
            </div>

            <button
              type="submit"
              className="btn-primary login-submit-btn"
              disabled={submitting || retryCountdown > 0 || !username.trim() || !password}
            >
              {submitting ? "로그인 확인 중..." : "로그인"}
            </button>
          </form>

          <div className="login-notice">
            <strong>계정 안내</strong>
            <p>
              별도 회원가입을 제공하지 않으며, 교무처 또는 시스템 관리자가 사전 발급한 계정으로만
              접속할 수 있습니다. 보안을 위해 30분 이상 미사용 시 자동 로그아웃됩니다.
            </p>
          </div>

          {serverOffline && (
            <div className="login-demo-box">
              <div className="login-demo-label">
                현재 로컬 환경에 인증 서버가 연결되어 있지 않습니다.
              </div>
              <button
                type="button"
                className="btn-secondary"
                style={{ width: "100%" }}
                onClick={onDemoLogin}
              >
                시연용 샘플 담당자로 둘러보기
              </button>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
