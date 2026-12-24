/* eslint-disable unicorn/no-await-expression-member -- 화면을 열고 한 곳만 보는 확인이 이어진다. */
import { closeOctober } from './facts.mjs';

const why = { reason: '이유를 적었습니다' };
const over = { overReason: '전시 준비에 꼭 필요합니다' };

async function seenCount(person) {
    return (await person.get('/audit?q=열람')).html.match(/<td>열람<\/td>/gu)?.length ?? 0;
}
async function stepsOf(person, kind, form) {
    return (await person.open(await person.ask(kind, form))).steps;
}
/** 버그마다 같은 조작을 하고 화면에 보이는 것을 돌려준다. 원래 앱에서는 expected가 보여야 한다. */
export const probes = [
    {
        expected: '지급 대기',
        async see(app) {
            const id = await (await app.as('nari')).ask('expense', { amount: '500000' });
            return (await (await app.as('taeho')).decide(id, 'approve')).value('상태');
        },
    },
    {
        expected: '팀장 본부장',
        see: async (app) =>
            stepsOf(await app.as('nari'), 'expense', {
                category: '접대비',
                memo: '한길상사 세 분과 점심 식사',
            }),
    },
    {
        expected: '팀장 재무',
        async see(app) {
            const nari = await app.as('nari');
            await nari.ask('expense', { amount: '300000', usedOn: '2026-11-03' });
            return stepsOf(nari, 'expense', { amount: '300000', usedOn: '2026-11-10' });
        },
    },
    {
        expected: '팀장',
        async see(app) {
            const nari = await app.as('nari');
            const id = await nari.ask('expense', { amount: '300000' });
            await (await app.as('taeho')).decide(id, 'reject', why);
            return stepsOf(nari, 'expense', { amount: '300000' });
        },
    },
    {
        expected: '재무 검토 중',
        async see(app) {
            const nari = await app.as('nari');
            const id = await nari.ask('expense', { amount: '600000' });
            await (await app.as('taeho')).decide(id, 'approve');
            await (await app.as('mina')).decide(id, 'ask', why);
            await nari.edit(id, 'expense', { amount: '550000' });
            return (await nari.submit(id)).value('상태');
        },
    },
    {
        expected: false,
        see: async (app) => (await (await app.as('nari')).open(17)).has('거두기'),
    },
    {
        expected: false,
        see: async (app) =>
            (await (await app.as('haneul')).post('/requests/1/withdraw')).has('삭제'),
    },
    {
        expected: true,
        async see(app) {
            const nari = await app.as('nari');
            const id = await nari.ask('expense', { amount: '3000000', ...over });
            await (await app.as('taeho')).decide(id, 'approve');
            await (await app.as('sora')).decide(id, 'approve');
            return (await (await app.as('mina')).open(id)).has('승인');
        },
    },
    {
        expected: '본부장: 차례 (조현수)',
        async see(app) {
            const period = { from: '2026-11-18', to: '2026-11-19', deputy: 'seojun' };
            await (await app.as('jaewon')).post('/absences', period);
            return (await (await app.as('seojun')).open(9)).line[0];
        },
    },
    {
        expected: '재무 검토 중',
        async see(app) {
            const id = await (await app.as('doyun')).ask('trip', { base: '1000000' });
            return (await (await app.as('jaewon')).decide(id, 'approve')).value('상태');
        },
    },
    {
        expected: false,
        see: async (app) => (await (await app.as('hyunsu')).decide(17, 'approve')).has('지급'),
    },
    {
        expected: '0건을 지급했습니다. 1건은 건너뛰었습니다.',
        async see(app) {
            const mina = await app.as('mina');
            await mina.post('/requests/5/pay');
            await (await app.as('hyunsu')).post('/requests/5/cancel-pay', why);
            return (await mina.post('/payments/pay', { ids: '5' })).notice;
        },
    },
    {
        expected: '재무팀 1,500,000원 790,000원 0원 710,000원 52% 여유',
        see: async (app) => (await (await app.as('mina')).get('/budgets')).row('재무팀'),
    },
    {
        expected: '끝나지 않은 달은 마감할 수 없습니다.',
        async see(app) {
            const hyunsu = await closeOctober(app);
            for (const id of [5, 16]) await (await app.as('mina')).post(`/requests/${id}/pay`);
            return (await hyunsu.post('/closing/2026-11/close')).notice;
        },
    },
    {
        expected: '마감한 달의 지급은 취소할 수 없습니다.',
        async see(app) {
            const hyunsu = await closeOctober(app);
            return (await hyunsu.post('/requests/11/cancel-pay', why)).notice;
        },
    },
    {
        expected: false,
        async see(app) {
            await (await app.as('haneul')).post('/requests/1/withdraw');
            return (await (await app.as('seojun')).get('/notices')).text.includes('회의용 다과');
        },
    },
    {
        expected: true,
        async see(app) {
            await (await app.as('mina')).decide(17, 'reject', why);
            return (await (await app.as('taeho')).get('/notices')).text.includes('반려되었습니다');
        },
    },
    {
        expected: '감사 0건, 책임자 1건',
        async see(app) {
            const eunbi = await app.as('eunbi');
            await eunbi.open(1);
            return `감사 ${await seenCount(eunbi)}건, 책임자 ${await seenCount(await app.as('hyunsu'))}건`;
        },
    },
    {
        expected: true,
        async see(app) {
            const person = await app.as('mina');
            await person.get('/team?status=paid&kind=&q=');
            await person.post('/logout');
            await person.post('/login', { id: 'jiwoo' });
            return (await person.get('/team')).text.includes('홍보물 인쇄 1차');
        },
    },
    {
        expected: undefined,
        see: async (app) =>
            (await (await app.as('haneul')).post('/requests/1/copy')).value('영수증 번호'),
    },
];
