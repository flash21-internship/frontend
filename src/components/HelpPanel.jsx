export default function HelpPanel({ open, onClose }) {
  if (!open) return null;

  return (
    <div
      className="help-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="서비스 이용 안내"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="help-panel">
        <div className="help-head">
          <h2 className="help-title">서비스 이용 안내</h2>
          <button type="button" className="btn-secondary" onClick={onClose}>
            닫기
          </button>
        </div>

        <div className="help-body">
          <section className="help-section">
            <h3>1. 3단계 심사 진행 방법</h3>
            <p>
              <strong>1단계</strong>에서 채용 조건을 입력하거나 공고문(PDF·DOCX·HWP)을 올리면
              조건이 자동 정리됩니다. <strong>2단계</strong>에서 필수·우대 조건을 확인하고 확정하면
              1차 기본 후보가 고정되며, <strong>3단계</strong>에서는 이 후보 안에서 조건을 더
              좁히고 근거 논문을 검토할 수 있습니다.
            </p>
          </section>

          <section className="help-section">
            <h3>2. 답변 출처 구분 기준</h3>
            <p>
              모든 응답은 <strong>DB 공식 데이터</strong>, <strong>업로드 공고문</strong>,{" "}
              <strong>AI 일반 안내 (참고용)</strong>으로 출처가 명시됩니다. 교수 개인의 실적과
              논문 사실은 반드시 DB 공식 데이터와 연결된 근거 논문을 통해서만 제공됩니다.
            </p>
          </section>

          <section className="help-section">
            <h3>3. 동명이인 및 확인 불가 항목</h3>
            <p>
              이름이 같은 후보가 조회되면 성명 옆에 <strong>동명이인</strong> 표시가 자동으로
              붙습니다. 식별번호와 소속 대학·학과를 함께 확인하세요. 영어 강의 가능 여부처럼 DB에
              없는 항목은 제외하지 않고 <strong>DB 확인 불가</strong>로 별도 안내합니다.
            </p>
          </section>

          <section className="help-section">
            <h3>4. 대화 용량(16K) 초과 시 이어가기</h3>
            <p>
              한 심사 화면의 대화 용량이 가득 차면 오답을 막기 위해 입력이 잠깁니다. 이때{" "}
              <strong>내용 정리 후 새 화면에서 이어가기</strong>를 누르면 확정한 조건과 기본 후보,
              추가 검색 기록이 그대로 복원됩니다.
            </p>
          </section>
        </div>
      </aside>
    </div>
  );
}
