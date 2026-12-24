/** 다시 띄우면 처음 자료로 돌아간다. */
export function createData() {
    return {
        people: [
            { id: 'haneul', name: '김하늘', role: 'staff', team: '디자인팀' },
            { id: 'doyun', name: '박도윤', role: 'staff', team: '개발팀' },
            { id: 'seojun', name: '이서준', role: 'lead', team: '디자인팀', away: false },
            { id: 'yujin', name: '최유진', role: 'lead', team: '개발팀', away: true },
            { id: 'mina', name: '정민아', role: 'finance', team: '재무팀' },
            { id: 'jiwoo', name: '한지우', role: 'finance', team: '재무팀' },
        ],
        requests: [
            {
                id: 1,
                owner: 'haneul',
                title: '회의용 다과',
                amount: 48_000,
                category: '식비',
                memo: '',
                status: 'submitted',
                rejections: 0,
                log: [{ who: '김하늘', what: '제출', why: '' }],
            },
            {
                id: 2,
                owner: 'doyun',
                title: '모니터 받침대',
                amount: 620_000,
                category: '비품',
                memo: '새 자리 네 곳',
                status: 'submitted',
                rejections: 0,
                log: [{ who: '박도윤', what: '제출', why: '' }],
            },
        ],
        next: 3,
    };
}
