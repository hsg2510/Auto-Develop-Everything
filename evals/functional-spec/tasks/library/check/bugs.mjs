// 정답표의 mutants와 같은 차례. 원래 앱에서는 모두 맞고 버그를 심은 앱에서는 하나라도 어긋나야 한다.
import { facts } from './final.mjs';
import { book, borrow, giveBack, hold } from './first-spec.mjs';

const F = (number) => facts[number - 1];
const forDesk = async (app, 회원, 책) =>
    (await (await app.as('유하람')).open('/desk/lend')).press('빌려 주기', { fill: { 회원, 책 } });

export default [
    F(12),
    F(32),
    F(17),
    async (app, t) => t.is((await borrow(await app.as('윤서진'), '겨울')).notice, '빌렸습니다.'),
    async (app, t) => {
        await app.close(1);
        t.has((await (await app.as('정가온')).open('/my/notices')).main, '느린 산책');
    },
    async (app, t) => t.has((await app.as('정가온')).main, '곧 돌려줄 책 느린 산책'),
    F(18),
    F(3),
    async (app, t) =>
        t.is((await forDesk(app, '배하루', '겨울')).notice, '늦은 책을 먼저 돌려주세요.'),
    async (app, t) => {
        const v = await (await app.as('정가온')).open('/my/settings');
        await v.press('저장하기', { fill: { '지난 대출 남기기': false } });
        await v.press('저장하기', { fill: { '지난 대출 남기기': true } });
        t.has((await v.open('/my/history')).main, '지난 대출이 없습니다.');
    },
    async (app, t) => {
        const v = await (await app.as('오세림')).open('/desk');
        t.has(v.main, '정○온');
        t.not(v.main, '정가온');
    },
    async (app, t) => t.has((await (await app.as('배하루')).open('/my')).main, '연체 6일 · 500원'),
    async (app, t) => {
        const v = await (await app.as('서도담')).open('/my');
        t.has((await v.press('기간 늘리기', { row: '빵' })).row('빵'), '10월 24일(토)까지');
    },
    async (app, t) => t.not((await (await app.as('정가온')).open('/rooms')).main, '10월 16일(금)'),
    async (app, t) =>
        t.is(
            (await book(await app.as('윤서진'), '10월 17일', '10–12시', { '몇 명': '2' })).notice,
            '별방은 3명부터 4명까지 씁니다.'
        ),
    async (app, t) => {
        await (
            await (await app.as('유하람')).open('/desk/rooms')
        ).press('안 왔음', { row: '배하루' });
        t.has(
            (await book(await app.as('배하루'), '10월 17일', '10–12시')).notice,
            '방을 잡을 수 없습니다.'
        );
    },
    async (app, t) => {
        const desk = await app.close(1);
        t.has(desk.notice, '예약 0건');
        t.has((await (await app.as('문나린')).open('/my')).main, '바람의 지도');
    },
    async (app, t) => {
        for (const name of ['서도담', '한별']) await hold(await app.as(name), '밤의 도서관');
        t.is(
            (await hold(await app.as('윤서진'), '밤의 도서관')).notice,
            '기다리는 사람이 많아 예약할 수 없습니다.'
        );
    },
    async (app, t) => {
        const v = await app.as('문나린');
        const ask = async (제목) =>
            (await v.open('/wishes')).press('신청하기', { fill: { 제목, 지은이: '아무' } });
        await (
            await (await app.as('유하람')).open('/wishes')
        ).press('들여놓지 않기', { fill: { 까닭: '절판' } });
        await ask('하나');
        t.is((await ask('둘')).notice, '신청했습니다.');
        t.has((await ask('셋')).notice, '한 달에 2권까지');
    },
    async (app, t) => {
        await (await (await app.as('유하람')).open('/books/5')).press('가리기');
        const v = await (await app.as('문나린')).open('/books/5');
        t.is(
            (await v.press('남기기', { fill: { '한 줄 평': '새 글' } })).notice,
            '사서가 가린 글은 고칠 수 없습니다.'
        );
        await giveBack(app, '느린 산책');
    },
];
