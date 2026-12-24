/** 다시 띄우면 처음 자료로 돌아간다. */
export function createData() {
    return {
        people: [
            { id: 'sora', name: '윤소라', role: 'patient', missed: 0 },
            { id: 'jun', name: '강준', role: 'patient', missed: 0 },
            { id: 'bom', name: '서봄', role: 'patient', missed: 3 },
            { id: 'desk', name: '접수대', role: 'desk' },
        ],
        doctors: [
            { id: 'lee', name: '이 원장 (내과)' },
            { id: 'park', name: '박 원장 (소아과)' },
        ],
        visits: [],
        waits: [],
        next: 1,
    };
}
