import { useEffect, useState } from "react";

export default function App() {
  const [status, setStatus] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    fetch("/api/status")
      .then((res) => (res.ok ? res.json() : Promise.reject(res.status)))
      .then(setStatus)
      .catch(() => setFailed(true));
  }, []);

  return (
    <main>
      <h1>교수 채용 검색</h1>
      {failed && <p role="alert">백엔드에 연결할 수 없습니다.</p>}
      {!failed && !status && <p>연결 확인 중</p>}
      {status && (
        <ul>
          <li>백엔드: 정상</li>
          <li>DB: {status.db ? "정상" : "연결 안 됨"}</li>
          <li>AI: {status.ai ? "정상" : "연결 안 됨"}</li>
        </ul>
      )}
    </main>
  );
}
