export const VARIANTS = [
  {
    id: "a",
    code: "시안 A",
    name: "2분할 워크벤치",
    desc: "좌측 질의·조건 추출 + 우측 상시 후보 표·근거",
  },
  {
    id: "b",
    code: "시안 B",
    name: "검색·필터 포털",
    desc: "상단 자연어 검색바·필터 중심 + 넓은 후보 디렉터리",
  },
  {
    id: "c",
    code: "시안 C",
    name: "3단 리서치 데스크",
    desc: "세션/이력 · 질의/후보 · 상시 근거 인스펙터 3컬럼",
  },
  {
    id: "d",
    code: "시안 D",
    name: "다크 커맨드 콘솔",
    desc: "고밀도 다크 모드 리서치 워크스페이스",
  },
];

export default function VariantBar({ activeVariant, onSelectVariant }) {
  const current = VARIANTS.find((v) => v.id === activeVariant) || VARIANTS[0];

  return (
    <div className={`variant-bar ${activeVariant === "d" ? "dark" : ""}`}>
      <div className="variant-bar-left">
        <span className="variant-bar-label">디자인 시안 비교</span>
        <div className="variant-tabs" role="tablist" aria-label="디자인 시안 선택">
          {VARIANTS.map((v) => (
            <button
              key={v.id}
              type="button"
              role="tab"
              aria-selected={activeVariant === v.id}
              className={`variant-tab ${activeVariant === v.id ? "active" : ""}`}
              onClick={() => onSelectVariant(v.id)}
            >
              <strong>{v.code}</strong>
              <span>{v.name}</span>
            </button>
          ))}
        </div>
      </div>
      <span className="variant-bar-desc">{current.desc}</span>
    </div>
  );
}
