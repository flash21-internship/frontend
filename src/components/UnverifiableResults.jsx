import { useMemo, useState } from "react";
import { formatRuleLabel, groupUnverifiable } from "../utils/criteriaModel.js";

const PAGE_SIZE = 10;

function Reasons({ issues, ruleMap }) {
  return (
    <ul className="review-reasons">
      {issues.map(({ criterion_id, reason }, index) => (
        <li key={`${criterion_id}-${index}`}>
          <strong>{formatRuleLabel(ruleMap.get(criterion_id)) || criterion_id}</strong>
          {" · "}{reason}
        </li>
      ))}
    </ul>
  );
}

export default function UnverifiableResults({ issues, ruleMap }) {
  const { applications, general } = useMemo(() => groupUnverifiable(issues), [issues]);
  const [page, setPage] = useState(0);
  const count = applications.length;
  const pages = Math.ceil(count / PAGE_SIZE);
  const current = Math.min(page, Math.max(0, pages - 1));
  const start = current * PAGE_SIZE;

  if (!count && !general.length) return null;
  return (
    <aside className="unverified-strip" aria-label="확인 불가 내역">
      {general.length > 0 && (
        <div className="review-general">
          <strong>전체 검색에 적용할 수 없는 조건</strong>
          <Reasons issues={general} ruleMap={ruleMap} />
        </div>
      )}
      {count > 0 && (
        <details className="review-apps">
          <summary>확인 불가 지원서 {count.toLocaleString("ko-KR")}건</summary>
          <p>지원서별로 확인하지 못한 조건을 모았습니다. 우대 조건만 확인할 수 없는 지원서는 검색 결과에도 표시됩니다.</p>
          <dl>
            {applications.slice(start, start + PAGE_SIZE).map(([id, reasons]) => (
              <div key={id}>
                <dt><span className="app-id-code warn">{id}</span></dt>
                <dd><Reasons issues={reasons} ruleMap={ruleMap} /></dd>
              </div>
            ))}
          </dl>
          {pages > 1 && (
            <nav aria-label="확인 불가 목록 페이지">
              <button type="button" disabled={!current} onClick={() => setPage(current - 1)}>이전</button>
              <span aria-live="polite">{current + 1} / {pages}</span>
              <button type="button" disabled={current + 1 >= pages} onClick={() => setPage(current + 1)}>다음</button>
            </nav>
          )}
        </details>
      )}
    </aside>
  );
}
