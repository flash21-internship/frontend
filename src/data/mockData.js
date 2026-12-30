export const MAX_CONTEXT_TOKENS = 16384;
export const CONTEXT_WARN_RATIO = 0.72;
export const CONTEXT_LOCK_RATIO = 0.88;

const CORE_PROFESSORS = [
  {
    id: "PROF-101",
    name: "김민수",
    department: "컴퓨터공학과",
    affiliation: "한국과학기술원(KAIST)",
    rank: "부교수",
    researchAreas: ["자연어처리", "LLM", "정보검색"],
    phdYear: 2018,
    recent3yScieCount: 6,
    firstAuthorCount: 4,
    matchedCriteria: ["컴퓨터공학/AI 관련 박사", "최근 3년 SCIE 2편 이상", "LLM/NLP 연구 실적"],
    unverifiedCriteria: ["영어 강의 가능 여부"],
    papers: [
      {
        id: "PAP-901",
        title: "Retrieval-Augmented SQL Generation with Schema-Aware Verification",
        journal: "IEEE TKDE (SCIE)",
        year: 2025,
        role: "교신저자",
        coAuthors: ["김민수", "박지훈", "이서연"],
      },
      {
        id: "PAP-902",
        title: "Efficient Korean Dense Retrieval for Academic Document Search",
        journal: "ACL Findings (SCIE 급)",
        year: 2024,
        role: "제1저자",
        coAuthors: ["김민수", "정우성"],
      },
      {
        id: "PAP-903",
        title: "Hallucination Mitigation in Enterprise Domain Chatbots",
        journal: "Information Processing & Management (SCIE)",
        year: 2023,
        role: "제1저자",
        coAuthors: ["김민수", "최유진"],
      },
    ],
  },
  {
    id: "PROF-102",
    name: "김민수",
    department: "전자전기공학과",
    affiliation: "포항공과대학교(POSTECH)",
    rank: "조교수",
    researchAreas: ["컴퓨터비전", "온디바이스 AI", "경량화"],
    phdYear: 2020,
    recent3yScieCount: 3,
    firstAuthorCount: 2,
    matchedCriteria: ["컴퓨터공학/AI 관련 박사", "최근 3년 SCIE 2편 이상"],
    unverifiedCriteria: ["영어 강의 가능 여부"],
    papers: [
      {
        id: "PAP-911",
        title: "Low-Bit Quantization for Edge Vision Transformers",
        journal: "IEEE TPAMI (SCIE)",
        year: 2025,
        role: "제1저자",
        coAuthors: ["김민수", "한도윤"],
      },
      {
        id: "PAP-912",
        title: "Hardware-Aware Pruning for Embedded Neural Networks",
        journal: "IEEE TNNLS (SCIE)",
        year: 2024,
        role: "공저자",
        coAuthors: ["강민재", "김민수"],
      },
    ],
  },
  {
    id: "PROF-103",
    name: "이서연",
    department: "인공지능대학원",
    affiliation: "서울대학교",
    rank: "부교수",
    researchAreas: ["자연어처리", "멀티모달", "문서 이해"],
    phdYear: 2017,
    recent3yScieCount: 5,
    firstAuthorCount: 3,
    matchedCriteria: ["컴퓨터공학/AI 관련 박사", "최근 3년 SCIE 2편 이상", "LLM/NLP 연구 실적"],
    unverifiedCriteria: ["영어 강의 가능 여부"],
    papers: [
      {
        id: "PAP-921",
        title: "Layout-Aware Table Extraction for Scientific PDFs",
        journal: "ACM TOIS (SCIE)",
        year: 2025,
        role: "교신저자",
        coAuthors: ["이서연", "김민수"],
      },
      {
        id: "PAP-922",
        title: "Cross-Lingual Embedding Alignment in Low-Resource Domains",
        journal: "Computational Linguistics (SCIE)",
        year: 2024,
        role: "제1저자",
        coAuthors: ["이서연", "오현우"],
      },
    ],
  },
  {
    id: "PROF-104",
    name: "박준호",
    department: "데이터사이언스학과",
    affiliation: "연세대학교",
    rank: "조교수",
    researchAreas: ["데이터베이스", "벡터 검색", "분산시스템"],
    phdYear: 2019,
    recent3yScieCount: 4,
    firstAuthorCount: 2,
    matchedCriteria: ["컴퓨터공학/AI 관련 박사", "최근 3년 SCIE 2편 이상"],
    unverifiedCriteria: ["영어 강의 가능 여부"],
    papers: [
      {
        id: "PAP-931",
        title: "Hybrid Relational-Vector Query Optimization in PostgreSQL",
        journal: "VLDB Journal (SCIE)",
        year: 2025,
        role: "제1저자",
        coAuthors: ["박준호", "윤지혜"],
      },
      {
        id: "PAP-932",
        title: "Index Partitioning for High-Dimensional Dense Embeddings",
        journal: "IEEE TKDE (SCIE)",
        year: 2023,
        role: "교신저자",
        coAuthors: ["박준호", "송태양"],
      },
    ],
  },
  {
    id: "PROF-105",
    name: "최유진",
    department: "소프트웨어학과",
    affiliation: "성균관대학교",
    rank: "조교수",
    researchAreas: ["AI 안전성", "LLM 평가", "자연어처리"],
    phdYear: 2021,
    recent3yScieCount: 2,
    firstAuthorCount: 2,
    matchedCriteria: ["컴퓨터공학/AI 관련 박사", "최근 3년 SCIE 2편 이상", "LLM/NLP 연구 실적"],
    unverifiedCriteria: ["영어 강의 가능 여부"],
    papers: [
      {
        id: "PAP-941",
        title: "Faithfulness Benchmarks for Grounded Academic QA Systems",
        journal: "TACL (SCIE)",
        year: 2025,
        role: "제1저자",
        coAuthors: ["최유진", "김민수"],
      },
    ],
  },
];

const LAST_NAMES = ["김", "이", "박", "최", "정", "강", "조", "윤", "장", "임", "한", "오", "서", "신", "권", "황"];
const FIRST_NAMES = [
  "도현", "지훈", "서진", "수빈", "현우", "지민", "민재", "유나", "태현", "은지",
  "준영", "하윤", "성민", "다은", "우진", "예린", "승현", "소연", "동혁", "민서",
  "민수", "서연", "준호", "유진",
];
const UNIVERSITIES = [
  "한국과학기술원(KAIST)",
  "포항공과대학교(POSTECH)",
  "서울대학교",
  "연세대학교",
  "성균관대학교",
  "고려대학교",
  "한양대학교",
  "경북대학교",
  "부산대학교",
  "울산과학기술원(UNIST)",
];
const DEPARTMENTS = [
  "컴퓨터공학과",
  "전자전기공학과",
  "인공지능대학원",
  "데이터사이언스학과",
  "소프트웨어학과",
];
const RANKS = ["정교수", "부교수", "조교수"];
const AREA_SETS = [
  ["자연어처리", "LLM", "정보검색"],
  ["컴퓨터비전", "온디바이스 AI", "경량화"],
  ["데이터베이스", "벡터 검색", "분산시스템"],
  ["멀티모달", "문서 이해", "자연어처리"],
  ["AI 안전성", "LLM 평가", "강화학습"],
  ["임베디드 시스템", "반도체 AI", "경량화"],
];
const JOURNALS = [
  "IEEE TKDE (SCIE)",
  "IEEE TPAMI (SCIE)",
  "ACM TOIS (SCIE)",
  "VLDB Journal (SCIE)",
  "IEEE TNNLS (SCIE)",
  "Information Processing & Management (SCIE)",
  "TACL (SCIE)",
];
const PAPER_TOPICS = [
  "Scalable Dense Retrieval for Academic Knowledge Graphs",
  "Adaptive Quantization for Low-Power Edge Inference",
  "Schema-Constrained Text-to-SQL Verification Frameworks",
  "Multimodal Document Layout Parsing in Institutional Archives",
  "Distributed Vector Indexing for Hybrid Relational Queries",
  "Robust Factuality Evaluation in Domain-Specific Language Models",
  "Federated Representation Learning for Heterogeneous Sensors",
];
const ROLES = ["제1저자", "교신저자", "공저자"];

function generateAdditionalProfessors(count) {
  const result = [];
  let paperSeq = 1001;

  for (let i = 0; i < count; i += 1) {
    const num = 106 + i;
    const name =
      LAST_NAMES[(i * 7 + 3) % LAST_NAMES.length] +
      FIRST_NAMES[(i * 5 + 1) % FIRST_NAMES.length];
    const affiliation = UNIVERSITIES[(i * 3 + 2) % UNIVERSITIES.length];
    const department = DEPARTMENTS[(i * 2 + 1) % DEPARTMENTS.length];
    const rank = RANKS[(i * 4 + 1) % RANKS.length];
    const researchAreas = AREA_SETS[i % AREA_SETS.length];
    const phdYear = 2010 + ((i * 3) % 14);
    const recent3yScieCount = (i * 5 + 2) % 9; // 0 ~ 8
    const firstAuthorCount = Math.min(recent3yScieCount, ((i * 3 + 1) % 5));
    const paperCount = Math.max(1, Math.min(3, recent3yScieCount || 1));

    const papers = [];
    for (let p = 0; p < paperCount; p += 1) {
      const coName =
        LAST_NAMES[(i + p + 4) % LAST_NAMES.length] +
        FIRST_NAMES[(i + p + 9) % FIRST_NAMES.length];
      papers.push({
        id: `PAP-${paperSeq++}`,
        title: `${PAPER_TOPICS[(i + p * 2) % PAPER_TOPICS.length]} (${2023 + ((i + p) % 3)})`,
        journal: JOURNALS[(i + p) % JOURNALS.length],
        year: 2023 + ((i + p) % 3),
        role: ROLES[(i + p) % ROLES.length],
        coAuthors: [name, coName],
      });
    }

    const matchedCriteria = ["컴퓨터공학/AI 관련 박사"];
    if (recent3yScieCount >= 2) matchedCriteria.push("최근 3년 SCIE 2편 이상");
    if (researchAreas.some((a) => ["자연어처리", "LLM", "LLM 평가"].includes(a))) {
      matchedCriteria.push("LLM/NLP 연구 실적");
    }

    result.push({
      id: `PROF-${num}`,
      name,
      department,
      affiliation,
      rank,
      researchAreas,
      phdYear,
      recent3yScieCount,
      firstAuthorCount,
      matchedCriteria,
      unverifiedCriteria: ["영어 강의 가능 여부"],
      papers,
    });
  }

  return result;
}

export const MOCK_PROFESSORS = [
  ...CORE_PROFESSORS,
  ...generateAdditionalProfessors(115),
];

export const TOTAL_DB_PAPERS = MOCK_PROFESSORS.reduce(
  (sum, prof) => sum + prof.papers.length,
  0
);

export const SAMPLE_UPLOADED_DOC = {
  id: "DOC-2026-01",
  fileName: "2026_상반기_AI학부_전임교원_채용공고.pdf",
  uploadedAt: "2026-12-29",
  excerpts: [
    {
      id: "EX-1",
      page: "p.1 · 지원 자격",
      text: "컴퓨터공학, 인공지능 또는 관련 분야 박사학위 소지자(임용 예정일 기준).",
      mappedCriterion: "필수: 컴퓨터공학/AI 관련 박사학위 소지",
    },
    {
      id: "EX-2",
      page: "p.1 · 연구 실적 기준",
      text: "기준일(2026-12-29)로부터 최근 3년 이내 SCIE급 학술지 논문 2편 이상 게재(주저자 또는 교신저자 포함).",
      mappedCriterion: "필수: 최근 3년 SCIE 논문 2편 이상",
    },
    {
      id: "EX-3",
      page: "p.2 · 우대 사항",
      text: "자연어처리(NLP), 대규모 언어모델(LLM) 또는 정보검색 분야 연구 실적 보유자 우대.",
      mappedCriterion: "우대: LLM/NLP 또는 정보검색 연구 실적",
    },
    {
      id: "EX-4",
      page: "p.2 · 강의 요건",
      text: "전공 과목 영어 강의(EMI) 진행이 가능한 지원자.",
      mappedCriterion: "확인 불가: 영어 강의 가능 여부 (DB 미보유 항목)",
    },
  ],
};

export function createDefaultCriteria(source = "chat") {
  return {
    id: `CRIT-${Date.now()}`,
    version: 1,
    baseDate: "2026-12-29",
    logic: "AND",
    source,
    confirmed: false,
    mandatory: [
      { id: "m1", label: "컴퓨터공학/AI 관련 박사학위 소지", enabled: true, field: "degree" },
      { id: "m2", label: "최근 3년 SCIE 논문 2편 이상", enabled: true, field: "scie_3y_min_2" },
    ],
    preferred: [
      { id: "p1", label: "자연어처리(NLP) / LLM 연구 실적", enabled: true, field: "nlp_llm" },
    ],
    unverified: [
      {
        id: "u1",
        label: "영어 강의 가능 여부",
        reason: "교수 DB에 강의 언어 정보가 없어 서류/면접 단계에서 확인 필요",
      },
    ],
  };
}
