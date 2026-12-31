# 프론트엔드 개발 로드맵

첫 통합 목표는 **질문·공고 입력 → 조건 카드 확인·확정 → 실 API 조회 → 근거가 포함된 결과 표**다. [README](README.md)의 역할 분담에 따라 A가 프론트엔드 화면·상태·엣지 보안을 맡으며, 백엔드([backend/ROADMAP.md](https://github.com/flash21-internship/backend/blob/dev/ROADMAP.md))와 동일한 **M1–M3** 공동 마일스톤으로 일정을 맞춘다.

[PR #6](https://github.com/flash21-internship/frontend/pull/6)(`feat/krds-portal-mockup`)으로 구현된 **KRDS 3단계 포털 목업, 백엔드 PR #10 세션 인증 UI, ARTEX Defense Playbook 기반 Nginx 엣지 하드닝**을 출발점(`A-00`)으로 삼는다. 백엔드 실 검색 API가 연결되기 전까지는 120명 샘플 데이터와 오프라인 시연 모드로 UX를 검증하고, `A-01`부터 순차적으로 실 API로 전환한다.

## 1. 개발 순서

```mermaid
flowchart TD
    A0["A-00 - KRDS 3-step UI mockup, Auth UI, ARTEX Nginx hardening (Done)"]
    A1["A-01 to A-02 - Live auth session and conversations/messages API"]
    A2["A-03 to A-04 - Criteria edit/confirm and first search table (application_id)"]
    M1["M1 - First search end-to-end with backend"]
    A3["A-05 to A-06 - Base pool, R1/R2 history, source badges and error recovery"]
    M2["M2 - Follow-up search and reset to base pool"]
    A4["A-07 to A-08 - Document upload/compare and 16K context recovery"]
    A5["A-09 - E2E, KWCAG 2.2 accessibility and security regression checks"]
    M3["M3 - End-to-end demo"]

    A0 --> A1
    A1 --> A2
    A2 --> M1
    M1 --> A3
    A3 --> M2
    M2 --> A4
    A4 --> A5
    A5 --> M3
```

## 2. A–B API 연동 인터페이스

백엔드 [PR #10](https://github.com/flash21-internship/backend/pull/10)(`refactor/b02-b04-modules`) 및 [통합 마일스톤 협의 안건](https://github.com/flash21-internship/backend/blob/dev/docs/MILESTONES.md)을 기준으로 아래 엔드포인트를 연동한다.

| 기능 영역 | 엔드포인트 | 요청 규격·보안 헤더 | 주요 오류 응답 UI 처리 |
|---|---|---|---|
| 세션 인증 | `GET /api/auth/me`, `POST /api/auth/login`, `POST /api/auth/logout` | `credentials: same-origin`, `cache: no-store`, 로그아웃 시 메모리 `X-CSRF-Token` | `401` 재로그인 유도, `403` 출처/CSRF 안내, `429` `Retry-After` 카운트다운, `503` 서버 점검 안내 |
| 대화·메시지 | `GET/POST /api/conversations`, `GET/POST /api/conversations/{cid}/messages` | 상태 변경 시 `X-CSRF-Token` + `Idempotency-Key` | `409 IN_PROGRESS`/`KEY_CONFLICT` 중복 요청 안내, `422` 입력 안내 |
| 조건 카드 | `GET/PATCH /api/conversations/{cid}/criteria`, `POST .../confirm`, `POST .../cancel` | `draft_id`·`revision` 전달, `X-CSRF-Token` + `Idempotency-Key` | `409 STALE_VERSION` 최신 조건 재조회, `422 UNVERIFIABLE_REQUIRED` 확인 불가 필수 조건 수정 안내 |
| 검색·근거 | `POST /api/conversations/{cid}/search`, `GET /api/conversations/{cid}/results/{rid}` | `criteria_version`·`limit`·`cursor` 전달 | `502`/`504` 직전 성공 결과 유지 + 동일 `Idempotency-Key` 재시도 버튼 |
| 문서 업로드 | `POST /api/documents` | `multipart/form-data` (최대 20MB, PDF/DOCX/HWP/TXT), `X-CSRF-Token` | `413` 용량 초과, `415` 형식 오류 안내 |
| 실시간 스트림 | `GET /api/events` (또는 `/events`) | 동시 연결 상한(Nginx·백엔드 503 보호) 준수 | `503` 시 지수 백오프 재연결 |

### 식별자 전환 원칙 (M1)
- 현재 목업(`src/data/mockData.js`)의 `professor_id`는 M1 실 API 연동 시 백엔드 응답 계약인 **`application_id`** 기준으로 전환한다.
- CSRF 토큰은 `localStorage`/`sessionStorage`에 저장하지 않고 **메모리 변수(`src/services/api.js`)**에만 보관하며, 로그아웃 시 메모리 대화·관심 후보 상태를 즉시 초기화한다.

## 3. A - 화면 및 연동 작업 목록

### 기반 및 선행 (완료)

- [x] **A-00 KRDS 포털 목업 & 엣지 보안** — 교육 공무원 대상 KRDS/KWCAG 2.2 기반 3단계 포털(`Pretendard GOV`, 글자 크기 3단계 조절, 이용 안내 패널, 120명 페이지네이션·결과 내 빠른 검색·동명이인 배지, 한글 IME Enter 조합 버그 수정), 백엔드 PR #10 세션 Auth UI(오프라인 시연 폴백 포함), ARTEX Defense Playbook 기반 `nginx.conf` 하드닝(`artex_log_hunter.py` 호환 로그 포함)과 `tests/security.test.mjs`·CI Docker 검증을 완료했다.

### M1까지 (첫 검색 실연동)

- [x] **A-01 인증 세션 실연동** — `/api/auth/me`·`login`·`logout`을 실제 백엔드와 연결해 검증한다. 30분 유휴 만료(`401`) 감지 시 메모리 상태를 정리하고 로그인 화면으로 복귀한다.
- [x] **A-02 대화·메시지 API 연동** — 좌상단 심사 선택 드롭다운과 `+ 새 심사`를 `/api/conversations` 커서 목록·생성 API에 연결하고, 질의 입력을 `/messages`로 전송해 `Idempotency-Key` 중복 방지와 `409` 안내를 처리한다.
- [x] **A-03 조건 카드 수정·확정·취소** — `CriteriaCard`의 체크·추가·삭제·확정·취소를 `/criteria` 계열 API와 연결한다. `draft_id`/`revision` 충돌(`409 STALE_VERSION`) 시 최신 초안을 다시 불러오고, 확인 불가 필수 조건(`422`)을 명확히 표시한다.
- [x] **A-04 첫 검색 결과 표·근거 패널** — `/search`·`/results/{rid}` 응답을 `CandidateWorkspace`에 연결하고 행 식별자를 불투명 `application_id`로 전환한다. 서버 커서 페이지네이션, 0건 안내, `unverifiable` 지원서 칩, 근거 자료(`논문`/`프로필`) 상세 패널을 검증한다. (동명이인 배지는 오프라인 시연 모드 `A-00`에서 유지)

### M2부터 M3까지

- [x] **A-05 기본 후보군 & 후속 검색 이력** — 확정된 `candidate_version`을 상단에 표시하고 `R1`/`R2` 탭 전환·재조회 및 `1차 기본 후보로 돌아가기`를 실 API 이력에 연결한다. 필수 조건 변경 취소 시 기존 상태를 보존하고, 실패한 검색으로 직전 성공 결과를 덮어쓰지 않는다.
- [ ] **A-06 출처 구분 & 오류·재시도 UX** — `DB 공식 데이터`, `업로드 공고문`, `AI 일반 안내 (참고용)` 출처 배지를 백엔드 `intent`/`source` 응답과 일치시키고, `502`/`503`/`504` 응답에 동일 `Idempotency-Key` 재시도 버튼을 제공한다.
- [ ] **A-07 채용 공고 업로드 & 원문 비교** — 드래그 앤 드롭 업로드(`PDF`, `DOCX`, `DOC`, `HWP`, `TXT`, `MD`, 20MB 이하)를 `POST /api/documents`에 연결하고, 조건 카드에서 원문 페이지·블록 위치 비교 뷰로 이동한다.
- [ ] **A-08 16K 컨텍스트 잠금 & 새 대화 복원** — 백엔드가 전달하는 컨텍스트 사용량으로 주의·잠금 배너를 표시하고, 잠금 시 요약 API를 호출해 조건·기본 후보군·결과 ID가 복원된 새 대화로 전환한다. 요약 실패 시 기존 대화에서 중복 생성 없이 재시도한다.
- [ ] **A-09 E2E·접근성·보안 회귀 검증** — KWCAG 2.2 키보드 내비게이션(Skip Navigation, 모달 `Escape`, 포커스 링)·글자 확대(보통/크게/아주 크게)·한글 IME 입력을 점검하고, `tests/security.test.mjs` 및 CI Docker 보안 스모크 테스트를 유지한다.

## 4. 공동 마일스톤과 완료 기준

| 단계 | 시연 절차 (프론트엔드 관점) | 통과 기준 |
|---|---|---|
| M1 - 첫 검색 | 로그인 → 질문 입력 → 조건 카드 수정·확정 → 결과 표 및 근거 논문 확인 | `application_id` 기준 후보와 근거가 백엔드 응답과 일치한다. 0건·확인 불가(`422`)·타임아웃(`504`)을 구분해 안내한다. |
| M2 - 후속 검색 | R1에서 조건 좁히기 → R2 탭 확인 → R1 재조회 → `1차 기본 후보로 돌아가기` | 기본 후보군 밖 인물이 노출되지 않으며, 필수 조건 변경 취소·검색 실패 시 직전 성공 결과가 유지된다. |
| M3 - 통합 시연 | 공고 파일 업로드 → 원문 비교 → 근거 확인 → 16K 잠금 후 새 대화로 이어가기 | 출처 배지가 일관되고, 새 대화에서 기존 조건·후보군·결과 이력이 중복 없이 복원된다. |

- [x] **M2 후속 검색과 기본 복귀 검증** — 2026-12-31 Chrome과 실제 API에서 기본 후보군 3명과 현재 결과 2명에 같은 추가 조건을 적용해 범위 차이를 확인했다. 이력 전환, 기본 복귀, 새로고침, 교체 취소와 503 후 재실행도 확인했다. [검증 환경과 남은 협의 사항](https://github.com/flash21-internship/backend/blob/dev/docs/MILESTONES.md#m2-decisions)

**M2 회귀 확인** — 기본 후보군이 `{1, 2, 3}`, R1이 `{1, 2}`이고 추가 조건에 맞는 전체 인물이 `{2, 3, 4}`일 때 R1에서 좁히면 `{2}`, 기본 후보군에서 다시 검색하면 `{2, 3}`만 표에 표시되어야 하며 `4`는 나타나지 않는다.

## 5. A 참여 협의 현황

세부 결정 사항은 백엔드 [MILESTONES.md](https://github.com/flash21-internship/backend/blob/dev/docs/MILESTONES.md)에서 함께 관리한다.

- [ ] **M1-3 식별자와 결과 집합** — `application_id` 외부 표시 형식과 커서 기반 페이지네이션 규격 확정
- [ ] **M1-4 조건과 정답** — 조건 카드 JSON 스키마(필수·우대·확인 불가) 및 필수 조건 확인 불가 시 확정 보류 UX 합의
- [ ] **M1-6 배포** — Nginx 프록시 `Origin`·`X-Forwarded-For`, HTTPS, 세션 만료·로그인 제한 안내 문구 확정
- [x] **[M2-1 범위](https://github.com/flash21-internship/backend/blob/dev/docs/MILESTONES.md#m2-decisions)** — 추가 검색은 직전 결과(현재 선택한 탭)를 기본으로 하고 명시한 범위를 우선한다. 카드에 ‘현재 결과 R2’ 또는 ‘기본 후보군 v1’을 표시한다. 기본 조건 교체는 별도로 확인한다.
  - [ ] **M3 연동** — [B-07](https://github.com/flash21-internship/backend/blob/dev/ROADMAP.md#b07-confidence)의 재질문을 표시한다. 필수 조건 누락이나 연산자 불일치는 점수와 무관하게 다시 확인하며 답변 전까지 기존 결과를 유지한다.
- [ ] **M3-1 문서** — 허용 파일 형식·최대 용량(20MB), 원문 페이지·블록 하이라이트 응답 구조 확정
- [ ] **M3-3 대화 복원** — 16K 컨텍스트 경고·잠금 임계치 및 요약 실패 시 재시도 플로우 합의

## 6. 운영 배포 전 엣지 보안 체크리스트

- [ ] `nginx.conf` 상단의 `default_server { server_name _; return 444; }` 주석을 해제하고 메인 `server` 블록에 실제 `server_name`을 지정한다.
- [ ] `vite.config.js`의 `sourcemap: false`와 `nginx.conf`의 `.map`/비-SPA 확장자 차단(`404`)·CSP `script-src 'self'` 정책을 유지한다.
- [ ] 백엔드 운영 환경 변수(`ARTEX_TRUST_PROXY=1`, `ARTEX_ALLOWED_HOSTS`, `ARTEX_DISABLE_DOCS=1`, `ARTEX_GUARD_DB_PATH`)와 프론트엔드 Nginx `artex_combined` 로그 수집(`artex_log_hunter.py` 호환)을 함께 활성화한다.
