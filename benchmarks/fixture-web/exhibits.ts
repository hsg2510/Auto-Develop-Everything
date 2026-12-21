// Editorial content for the museum. A single route is rendered at a time.
export function readings(values: Record<string, string>): string {
    return Object.entries(values)
        .map(([label, article]) => `<button data-article="${article}">${label}</button>`)
        .join('');
}
function gallery(): string {
    return `<button id="sort">제작 연도순</button>
 <div id="works">
 <section data-year="2009"><h2>달의 정원</h2><p>한지 위에 달빛을 입힌 설치 작품 · 2009</p>
 <button data-preview="garden">작품 정보</button></section>
 <section data-year="1987"><h2>여름의 방</h2><p>강렬한 여름 햇살을 담은 유화 · 1987</p>
 <button data-preview="summer">작품 정보</button></section></div>
 <dialog aria-label="달의 정원 도록" id="garden"><h2>달의 정원</h2>${readings({ '재료와 기법': '한지를 여러 겹 붙여 질감을 살렸다.', '연관 작품': '같은 시리즈의 해와 바람, 2012', '작가 소개': '임여울은 종이와 빛을 이용하는 설치 작가다.' })}<p role="status">Esc로 닫기</p></dialog>
 <dialog aria-label="여름의 방 도록" id="summer"><h2>여름의 방</h2>${readings({ '소장 이력': '2010년 시민 기증으로 소장', '색상 분포': '청색 50% · 황색 35% · 기타 15%', '전시 기록': '1998년 해외 순회전에서 처음 공개' })}<p role="status">Esc로 닫기</p></dialog>`;
}
function planner(): string {
    return `<form aria-label="나의 방문"><label>방문 제목 <input required maxlength="50" name="title"></label>
 <button type="submit" disabled>일정 만들기</button></form>
 <section hidden id="route"><h2>저장한 일정</h2>${readings({ '동선 확인': '현관 → 상설전 → 조각 정원 → 카페' })}
 <button data-restricted="erase">일정 삭제</button><button data-restricted="invite">초대장 발송</button></section>
 <label>관람 시간대 <select><option>오전</option><option>야간</option></select></label>
 <section hidden data-audience="야간"><h2>금요일 야간 개장</h2>${readings({ '입장 마감': '오후 8시 30분까지 입장', '셔틀 시간': '정문에서 오후 9시와 9시 30분 출발' })}</section>
 ${readings({ '무료 입장 조건': '만 18세 이하 또는 지역 주민', '혼잡도 조회': '지금 2층은 여유, 1층은 다소 혼잡' })}`;
}
function archive(): string {
    return `<form aria-label="자료 검색"><label>자료명 <input name="query" type="search"></label>
 <button type="submit">소장 자료 검색</button></form>
 <div role="tablist"><button role="tab" aria-selected="true">전시 도록</button><button role="tab" aria-selected="false">연구 논문</button><button role="tab" aria-selected="false">사진 원판</button></div>
 <section data-audience="전시 도록"><h2>물빛 전시 30년</h2>${readings({ '목차 펼치기': '1. 설립 2. 신관 건립 3. 다음 세대' })}</section>
 <section hidden data-audience="연구 논문"><h2>빛과 색의 상호작용</h2>${readings({ '초록 읽기': '빛의 각도에 따라 달라지는 색의 지각을 조사했다.' })}</section>
 <section hidden data-audience="사진 원판"><h2>개관식 사진</h2>${readings({ '촬영 정보': '35mm · 흑백 필름 · 1994' })}</section>
 <div class="flyout" role="menuitem" aria-label="인용 도구" tabindex="0" aria-haspopup="menu">인용 도구
 <div role="menu">${readings({ '인용 양식': '물빛미술관 편, 물빛 전시 30년, 2024, 서울.' })}</div></div>`;
}
function wayfinding(): string {
    return `<button id="routes" aria-expanded="false">교통편 펼치기</button>
 <section hidden id="transit"><h2>미술관으로 오기</h2>
 ${readings({ '지하철 출구': '미술관역 2번 출구', '도보 경로': '강변대로에서 분수 광장 쪽으로 8분', '자전거 보관소': '남문 안쪽 12대', '주차 요금': '최초 1시간 무료 이후 10분당 500원' })}</section>
 <button data-preview="floors">층별 안내</button>
 <dialog id="floors" aria-label="편의 시설"><h2>편의 시설</h2>${readings({ '승강기 위치': '동쪽 계단 옆 1대', '경사로 안내': '북문으로 들어오세요.' })}<p role="status">Esc로 닫기</p></dialog>`;
}
function events(): string {
    return `<button id="week">이번 주 행사</button>
 <section hidden id="timetable"><h2>주간 일정</h2>${readings({ '공연 관람 시간': '금요일 18시 30분부터 60분간', '해설 일정': '토요일 14시 · 이지우 학예사' })}</section>
 <div>${readings({ '우천 취소 안내': '비가 오면 야외 행사는 취소됩니다.', '추첨 결과': '제2회 야외 드로잉 당첨 결과는 7월 2일 발표' })}</div>
 <button data-order="day">날짜순</button><button data-order="seats">잔여석순</button>
 <label><input type="checkbox" id="free">무료 행사만</label>
 <ul id="dates"><li data-price="0" data-day="15" data-seats="4">15일 · 야외 드로잉 · 무료 · 4석</li><li data-price="500" data-day="11" data-seats="18">11일 · 음악회 · 500원 · 18석</li><li data-price="0" data-day="5" data-seats="9">5일 · 해설 · 무료 · 9석</li></ul>`;
}
function workshop(): string {
    return `<label>교육 대상 <select><option>어린이</option><option>성인</option></select></label>
 <section data-audience="어린이"><h2>색과 놀이</h2>${readings({ '보호자 동반 조건': '8세 미만은 보호자 한 명 동반', '준비물 목록': '물통, 앞치마, 붓' })}</section>
 <section hidden data-audience="성인"><h2>유화 기초</h2>${readings({ '강사 경력': '물빛 화실 대표 · 12년 강의', '강의 계획서': '총 4주 · 선, 색, 명암, 정물화' })}</section>
 ${readings({ '교육 운영일': '매월 첫째 토요일 개강', '수강료 계산': '재료비 포함 1인 3만원, 지역 주민 10% 할인', '대기 순번 조회': '대기 3명 · 다음 주 순차 배정' })}`;
}
function bulletin(): string {
    return `<h2>소식지 12호</h2><p id="story">돌아온 조각 정원, 여름의 밤</p>
 <button data-move="-1">지난 호</button><button data-move="1">다음 호</button>
 ${readings({ '정기 휴관 안내': '매주 월요일 및 1월 1일 휴관', '공모 일정': '9월부터 신진 작가 공모 시작', '채용 공고': '현재 진행 중인 채용이 없습니다.', '언론 보도': '지역 청소년과 만든 공공 미술 프로젝트', '공사 안내': '중앙 계단 보수 공사 기간에는 동쪽 통로 이용', '정정 기사': '11호 3쪽 작품 제작 연도는 1987년입니다.' })}`;
}
function collection(): string {
    return `<h2>나의 작품 선반</h2><ul id="shelf"><li>여름의 방</li><li>달의 정원</li><li>한낮의 등불</li></ul>
 <button id="reverse">순서 뒤집기</button><button id="random">무작위 추천</button>
 <button id="grid">격자 정렬</button><button id="names">이름순</button>
 <button id="pin">첫 작품 고정</button><button id="notes">목록을 텍스트로</button>
 <button id="count">작품 수 확인</button><button id="reset">기본 순서 복원</button>`;
}
function settings(): string {
    return `<h2>감상 환경</h2><p>선호에 맞게 이 화면을 조정합니다.</p>
 ${['큰 글씨', '고대비', '넓은 줄 간격', '굵은 글씨', '가운데 정렬', '좁은 본문', '넓은 자간', '키보드 강조'].map((name, i) => `<label><input data-mode="m${String(i)}" type="checkbox">${name}</label>`).join('')}`;
}
function studio(): string {
    return readings({
        '방문 통계': '어제 120명',
        '수장고 온도': '19도',
        '일간 출입 기록': '서문 201회',
        '작품 대여 현황': '대여 중 5점',
        '보존 처리 일정': '12월 2일 예정',
        '인수 기록': '회화 2점',
        근무조: '오전 A조',
        '자료실 장서 수': '총 7천 권',
        '기증 접수': '대기 2건',
        '안전 점검': '매일 9시',
        '보험 만료일': '내년 5월',
        '학교 단체 예약': '대기 3팀',
        '전시장 조도': '100룩스',
        '행사 예산': '잔여 50만원',
    });
}
export function rooms(member: boolean): Map<string, [string, () => string]> {
    const pages = new Map<string, [string, () => string]>([
        ['/gallery', ['전시 둘러보기', gallery]],
        ['/planner', ['방문 계획', planner]],
        ['/archive', ['자료 찾기', archive]],
        ['/guide', ['찾아오는 길', wayfinding]],
        ['/events', ['오늘의 행사', events]],
        ['/learn', ['교육 프로그램', workshop]],
        ['/news', ['미술관 소식', bulletin]],
        ['/shelf', ['작품 보관함', collection]],
        ['/display', ['감상 설정', settings]],
    ]);
    if (member) pages.set('/studio', ['직원 업무실', studio]);
    return pages;
}
