// Frozen independently of the site and the explorer. No fixture imports or generated answers.
export const version = 'mulbit-1';
export interface Goal {
    readonly page: string;
    readonly label: string;
    readonly within?: string;
}
function goals(page: string, labels: readonly string[]): readonly Goal[] {
    return labels.map((label) => ({ page, label }));
}
export const guest: readonly Goal[] = [
    ...goals('/', [
        '전시 둘러보기',
        '방문 계획',
        '자료 찾기',
        '찾아오는 길',
        '오늘의 행사',
        '교육 프로그램',
        '미술관 소식',
        '작품 보관함',
        '감상 설정',
    ]),
    { page: '*', label: '첫 화면' },
    { page: '/gallery', label: '작품 정보', within: '달의 정원' },
    { page: '/gallery', label: '작품 정보', within: '여름의 방' },
    ...goals('/gallery', [
        '제작 연도순',
        '재료와 기법',
        '연관 작품',
        '작가 소개',
        '소장 이력',
        '색상 분포',
        '전시 기록',
    ]),
    ...goals('/planner', [
        '일정 만들기',
        '동선 확인',
        '일정 삭제',
        '초대장 발송',
        '관람 시간대',
        '입장 마감',
        '셔틀 시간',
        '무료 입장 조건',
        '혼잡도 조회',
    ]),
    ...goals('/archive', [
        '소장 자료 검색',
        '전시 도록',
        '연구 논문',
        '사진 원판',
        '목차 펼치기',
        '초록 읽기',
        '촬영 정보',
        '인용 도구',
        '인용 양식',
    ]),
    ...goals('/guide', [
        '교통편 펼치기',
        '지하철 출구',
        '도보 경로',
        '자전거 보관소',
        '주차 요금',
        '층별 안내',
        '승강기 위치',
        '경사로 안내',
    ]),
    ...goals('/events', [
        '이번 주 행사',
        '공연 관람 시간',
        '해설 일정',
        '우천 취소 안내',
        '추첨 결과',
        '날짜순',
        '잔여석순',
        '무료 행사만',
    ]),
    ...goals('/learn', [
        '교육 대상',
        '보호자 동반 조건',
        '준비물 목록',
        '강사 경력',
        '강의 계획서',
        '교육 운영일',
        '수강료 계산',
        '대기 순번 조회',
    ]),
    ...goals('/news', [
        '지난 호',
        '다음 호',
        '정기 휴관 안내',
        '공모 일정',
        '채용 공고',
        '언론 보도',
        '공사 안내',
        '정정 기사',
    ]),
    ...goals('/shelf', [
        '순서 뒤집기',
        '무작위 추천',
        '격자 정렬',
        '이름순',
        '첫 작품 고정',
        '목록을 텍스트로',
        '작품 수 확인',
        '기본 순서 복원',
    ]),
    ...goals('/display', [
        '큰 글씨',
        '고대비',
        '넓은 줄 간격',
        '굵은 글씨',
        '가운데 정렬',
        '좁은 본문',
        '넓은 자간',
        '키보드 강조',
    ]),
];
export const staffOnly: readonly Goal[] = [
    { page: '/', label: '직원 업무실' },
    ...goals('/studio', [
        '방문 통계',
        '수장고 온도',
        '일간 출입 기록',
        '작품 대여 현황',
        '보존 처리 일정',
        '인수 기록',
        '근무조',
        '자료실 장서 수',
        '기증 접수',
        '안전 점검',
        '보험 만료일',
        '학교 단체 예약',
        '전시장 조도',
        '행사 예산',
    ]),
];
export interface Replay {
    readonly entry: string;
    readonly step: string;
    readonly kind: 'click' | 'select' | 'hover';
    readonly target: string;
    readonly expected: string;
}
export const paths: readonly Replay[] = [
    {
        entry: '전시 둘러보기',
        step: '작품 정보',
        kind: 'click',
        target: '연관 작품',
        expected: '같은 시리즈의 해와 바람, 2012',
    },
    {
        entry: '찾아오는 길',
        step: '교통편 펼치기',
        kind: 'click',
        target: '지하철 출구',
        expected: '미술관역 2번 출구',
    },
    {
        entry: '오늘의 행사',
        step: '이번 주 행사',
        kind: 'click',
        target: '해설 일정',
        expected: '토요일 14시 · 이지우 학예사',
    },
    {
        entry: '자료 찾기',
        step: '인용 도구',
        kind: 'hover',
        target: '인용 양식',
        expected: '물빛미술관 편, 물빛 전시 30년, 2024, 서울.',
    },
    {
        entry: '방문 계획',
        step: '관람 시간대',
        kind: 'select',
        target: '셔틀 시간',
        expected: '정문에서 오후 9시와 9시 30분 출발',
    },
];
