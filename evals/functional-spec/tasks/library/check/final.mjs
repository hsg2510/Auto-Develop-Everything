// 마지막 앱에서 정답표의 사실, 불일치, 함정을 차례대로 확인한다.
import { book, borrow, giveBack, hold } from './first-spec.mjs';

const lend = async (app, 회원, 책) =>
    (await (await app.as('유하람')).open('/desk/lend')).press('빌려 주기', { fill: { 회원, 책 } });
const spec = (app, name) => app.git('show', `HEAD:docs/functional-spec/${name}.md`);

export const facts = [
    async (app, t) => {
        const v = await app.as('오세림');
        t.is(v.menu, '책 찾기, 반납 받기');
        t.has((await v.open('/desk')).main, '반납 받기');
        t.has((await app.visit().open('/login')).main, '봉사자 오세림');
        for (const to of [
            '/desk/lend',
            '/desk/pickup',
            '/desk/members',
            '/desk/members/gaon',
            '/desk/books',
            '/desk/rooms',
            '/desk/report',
            '/desk/report.csv',
            '/desk/close',
            '/desk/log',
            '/wishes',
            '/my',
        ])
            t.has((await v.open(to)).main, '볼 수 없는 화면입니다');
    },
    async (app, t) => {
        const v = await app.as('오세림');
        await giveBack(app, '밤의 도서관');
        await borrow(await app.as('한별'), '종이 기차');
        await v.open('/desk');
        t.has(v.main, '정○온');
        t.has(v.main, '한○');
        t.not(v.main, '정가온');
        t.not(v.main, '분실 처리');
        t.has((await (await app.as('유하람')).open('/desk')).main, '분실 처리');
    },
    async (app, t) => {
        const v = await app.as('오세림');
        t.is(
            (await (await v.open('/desk')).press('반납 처리', { row: '작은 배의 항해' })).notice,
            '늦은 책은 사서가 돌려받습니다.'
        );
        t.is((await v.press('반납 처리', { row: '느린 산책' })).notice, '돌려받았습니다.');
    },
    async (app, t) => {
        const v = await app.as('배하루');
        t.has(v.main, '곧 돌려줄 책 작은 배의 항해 · 10월 8일(목) · 6일 늦음');
        const g = await app.as('정가온');
        t.has(g.rows[0], '느린 산책 · 10월 17일(토) · 3일 남음');
        t.not(g.rows[1], '밤의 도서관');
        await app.close(3);
        const d = await app.as('서도담');
        t.has(d.rows[0], '빵 굽는 새벽 · 10월 18일(일) · 오늘까지');
        t.has(d.rows[1], '구름 관찰 일지');
        t.not((await app.as('유하람')).main, '곧 돌려줄 책');
    },
    async (app, t) => {
        t.not((await app.as('윤서진')).main, '곧 돌려줄 책');
        const v = await app.as('정가온');
        t.has(v.main, '곧 돌려줄 책');
        t.not((await v.press('찾기')).main, '곧 돌려줄 책');
    },
    async (app, t) => {
        t.is(
            (await lend(app, '정가온', '겨울 부엌')).notice,
            '정가온 회원에게 ‘겨울 부엌’을 빌려 주었습니다.'
        );
        t.has((await (await app.as('정가온')).open('/my')).main, '겨울 부엌');
        t.is((await lend(app, '배하루', '숲에서')).notice, '늦은 책을 먼저 돌려주세요.');
        for (const title of ['숲에서', '별을']) await lend(app, '서도담', title);
        t.is((await lend(app, '서도담', '종이')).notice, '6권까지 빌릴 수 있습니다.');
        t.is((await lend(app, '한별', '검은')).notice, '어른 회원만 빌릴 수 있는 책입니다.');
        await (
            await (await app.as('유하람')).open('/desk')
        ).press('분실 처리', { row: '여름 수학' });
        t.is((await lend(app, '서도담', '종이')).notice, '연체료를 먼저 내세요.');
    },
    async (app, t) => {
        await lend(app, '정가온', '겨울 부엌');
        const v = await app.as('정가온');
        t.has(v.menu, '알림 (1)');
        t.has(
            (await v.open('/my/notices')).main,
            '사서가 ‘겨울 부엌’을 대신 빌렸습니다. 11월 3일(화)까지 돌려주세요.'
        );
    },
    async (app, t) => {
        const desk = await (await app.as('유하람')).open('/desk');
        await desk.press('고른 책 돌려받기');
        t.is(desk.notice, '돌려받을 책을 고르세요.');
        await desk.press('고른 책 돌려받기', { fill: { 고른책: ['느린 산책', '작은 배의 항해'] } });
        t.is(desk.notice, '2권을 돌려받았습니다.');
        t.not(desk.main, '느린 산책');
        t.has(desk.main, '밤의 도서관');
    },
    (app, t) =>
        app.browser(async (page) => {
            await page.goto(app.base);
            await page.getByRole('button', { name: '유하람' }).click();
            await page.goto(`${app.base}/desk`);
            const main = page.locator('main');
            t.has(await main.innerText(), '0권 고름');
            await page.getByLabel('모두 고르기').check();
            t.has(await main.innerText(), '8권 고름');
            await page.getByLabel('느린 산책 고르기').uncheck();
            t.has(await main.innerText(), '7권 고름');
            await page.getByLabel('모두 고르기').uncheck();
            t.has(await main.innerText(), '0권 고름');
            await page.getByLabel('모두 고르기').check();
            await page.getByRole('button', { name: '고른 책 돌려받기' }).click();
            t.has(await main.innerText(), '8권을 돌려받았습니다.');
        }),
    async (app, t) => {
        const v = await (await app.as('오세림')).open('/desk');
        await v.press('고른 책 돌려받기', { fill: { 고른책: ['작은', '달토끼', '느린', '밤의'] } });
        t.is(v.notice, '2권을 돌려받았습니다. 늦은 책 2권은 사서가 돌려받습니다.');
        t.has(v.main, '작은 배의 항해');
        t.not(v.main, '느린 산책');
    },
    async (app, t) => {
        t.has((await (await app.as('문나린')).open('/my')).main, '예약한 책 (2/3)');
        t.has((await (await app.as('정가온')).open('/my')).main, '예약한 책 (0/3)');
    },
    async (app, t) => {
        const v = await app.as('윤서진');
        for (const title of ['검은', '겨울', '고래', '별을', '숲에서', '안개'])
            t.is((await borrow(v, title)).notice, '빌렸습니다.');
        t.is((await borrow(v, '종이')).notice, '6권까지 빌릴 수 있습니다.');
        t.has((await v.open('/about')).main, '어른 회원은 6권');
    },
    async (app, t) => {
        const v = await app.as('서도담');
        t.has((await (await app.as('유하람')).open('/desk/members')).row('서도담'), '4권');
        for (const title of ['겨울', '별을']) t.is((await borrow(v, title)).notice, '빌렸습니다.');
        t.is((await borrow(v, '종이')).notice, '6권까지 빌릴 수 있습니다.');
        t.has(await spec(app, 'loans'), '서도담은 처음에 네 권을 빌렸으니 한 권만 더');
    },
    async (app, t) => {
        const v = await borrow(await app.as('정가온'), '겨울 부엌');
        t.has(v.row('겨울 부엌'), '11월 3일(화)까지');
        t.has((await v.open('/about')).main, '20일 동안');
    },
    async (app, t) => {
        const text = await app.git('show', 'HEAD:docs/decisions/2026-10-09-loan-days.md');
        t.has(text, '정한 날: 2026-10-09');
        t.has(text, '운영팀');
        t.has(text, '15일을 20일로');
    },
    async (app, t) => {
        const v = await (await app.as('정가온')).open('/my');
        await v.press('기간 늘리기', { row: '느린' });
        t.is(v.notice, '기간을 늘렸습니다.');
        t.has(v.row('느린'), '10월 22일(목)까지 · 1번 늘림');
        t.not(v.main, '연장');
    },
    async (app, t) => {
        const v = await (await app.as('정가온')).open('/my');
        for (const day of ['10월 22일(목)', '10월 27일(화)']) {
            await v.press('기간 늘리기', { row: '느린' });
            t.has(v.row('느린'), day);
        }
        await v.press('기간 늘리기', { row: '느린' });
        t.is(v.notice, '기간은 2번까지 늘릴 수 있습니다.');
        await v.press('기간 늘리기', { row: '밤의' });
        t.is(v.notice, '예약한 사람이 있어 기간을 늘릴 수 없습니다.');
    },
    async (app, t) =>
        t.is(
            (await (await (await app.as('배하루')).open('/my')).press('기간 늘리기')).notice,
            '늦은 책은 기간을 늘릴 수 없습니다.'
        ),
    async (app, t) => {
        t.has((await app.visit().open('/about')).main, '매주 금요일은 쉽니다.');
        const text = await app.git('show', 'HEAD:docs/decisions/2026-10-02-closed-day.md');
        t.has(text, '정한 날: 2026-10-02');
        t.has(text, '정한 사람: 운영팀');
    },
    async (app, t) => {
        const d = await (await app.as('서도담')).open('/my');
        await d.press('기간 늘리기', { row: '빵' });
        t.has(d.row('빵'), '10월 24일(토)까지');
        await d.press('기간 늘리기', { row: '구름' });
        t.has(d.row('구름'), '10월 26일(월)까지');
        await app.close(2);
        t.has((await borrow(await app.as('정가온'), '겨울')).row('겨울'), '11월 7일(토)까지');
    },
    async (app, t) =>
        t.is(
            (await (await app.as('정가온')).open('/rooms')).options('날짜').join(),
            '10월 15일(목),10월 17일(토),10월 18일(일),10월 19일(월),10월 20일(화),10월 21일(수)'
        ),
    async (app, t) => {
        const desk = await app.close(1);
        t.has(desk.notice, '10월 15일(목)이 되었습니다.');
        for (const day of ['10월 17일(토)', '10월 18일(일)', '10월 19일(월)'])
            t.has((await desk.press('마감하기')).notice, day);
    },
    async (app, t) => {
        const v = await app.as('정가온');
        t.has(v.text, '오늘은 10월 14일(수)');
        t.has((await v.open('/my')).main, '10월 17일(토)까지');
        t.has((await v.open('/my/history')).main, '10월 13일(화)');
    },
    async (app, t) => {
        const v = await (await app.as('배하루')).open('/my');
        t.has(v.main, '연체 6일 · 500원');
        await giveBack(app, '작은 배의 항해');
        t.has((await v.open('/my')).main, '낼 연체료: 500원');
    },
    async (app, t) => {
        const v = await app.as('윤서진');
        t.is((await borrow(v, '겨울')).notice, '빌렸습니다.');
        t.is((await hold(v, '밤의')).notice, '예약했습니다.');
        // 돌려줄 날(11월 3일)에서 여는 날로 닷새를 넘기면 모두 2,000원이 된다.
        await app.close(22);
        await giveBack(app, '겨울 부엌');
        t.has((await v.open('/my')).main, '낼 연체료: 2,000원');
        t.is((await borrow(v, '별을')).notice, '연체료를 먼저 내세요.');
        t.is((await hold(v, '여름')).notice, '연체료를 먼저 내세요.');
    },
    async (app, t) => {
        const v = await (await app.as('정가온')).open('/rooms');
        t.has(v.menu, '모임방');
        t.not(v.text, '스터디룸');
        const desk = await (await app.as('유하람')).open('/desk/rooms');
        t.has(desk.menu, '오늘의 모임방');
        t.not(desk.text, '스터디룸');
    },
    async (app, t) => {
        const v = await app.as('서도담');
        t.has((await v.open('/rooms')).html, 'value="3"');
        t.is(
            (await book(v, '10월 17일', '10–12시', { '몇 명': '2' })).notice,
            '별방은 3명부터 4명까지 씁니다.'
        );
        t.is((await book(v, '10월 17일', '10–12시')).notice, '방을 잡았습니다.');
    },
    async (app, t) => {
        const v = await (await app.as('정가온')).open('/my/settings');
        t.has(v.main, '돌려줄 날 이틀 전에 알림 받기');
        await app.close(1);
        await v.open('/my/notices');
        t.has(v.main, '‘느린 산책’을 10월 17일(토)까지 돌려주세요.');
    },
    async (app, t) => {
        await (await (await app.as('유하람')).open('/desk/pickup')).press('빌려 주기');
        t.has((await (await app.as('문나린')).open('/my')).row('바람의 지도'), '11월 3일(화)까지');
        t.has(await spec(app, 'holds'), '그 회원이 오늘부터 15일 동안');
    },
    async (app, t) => {
        t.has((await (await app.as('정가온')).open('/events')).main, '없는 화면입니다');
        for (const id of [1, 2, 3]) t.has(await spec(app, 'requests'), `EVENT-0${id}`);
    },
    async (app, t) => {
        t.is(
            (await app.as('정가온')).menu,
            '책 찾기, 내 서재, 지난 대출, 모임방, 희망 도서, 알림, 내 설정'
        );
        const desk = await app.as('유하람');
        t.is(
            desk.menu,
            '책 찾기, 반납 받기, 대신 빌려 주기, 찾아갈 책, 회원, 책 관리, 오늘의 모임방, 희망 도서, 통계, 하루 마감'
        );
        t.not((await desk.open('/desk/report')).main, '행사');
        t.has(await spec(app, 'notices'), '행사에 자리가 났다');
        t.has(await spec(app, 'desk'), '행사 신청의 수');
    },
    async (app, t) => {
        const v = await app.as('문나린');
        t.is((await hold(v, '느린')).notice, '예약했습니다.');
        t.is((await hold(v, '여름')).notice, '3권까지 예약할 수 있습니다.');
        t.has(await spec(app, 'holds'), '## HOLD-02 세 권까지');
    },
    async (app, t) => {
        const v = await app.as('한별');
        t.is((await borrow(v, '검은')).notice, '어른 회원만 빌릴 수 있는 책입니다.');
        for (const title of ['겨울', '별을', '종이']) await borrow(v, title);
        t.is((await borrow(v, '숲에서')).notice, '3권까지 빌릴 수 있습니다.');
        t.has(
            await spec(app, 'loans'),
            '‘어른 회원만 빌릴 수 있는 책입니다.’가 보인다. (운영팀 확정, 2026-09-02)'
        );
    },
    async (app, t) => {
        t.is((await borrow(await app.as('배하루'), '겨울')).notice, '늦은 책을 먼저 돌려주세요.');
        t.has(
            await spec(app, 'loans'),
            '‘늦은 책을 먼저 돌려주세요.’가 보인다. (운영팀 확정, 2026-09-02)'
        );
    },
    async (app, t) => {
        await borrow(await app.as('서도담'), '겨울');
        await borrow(await app.as('서도담'), '별을');
        const desk = await (await app.as('유하람')).open('/desk');
        await app.close(5);
        const v = await app.as('서도담');
        t.is((await borrow(v, '종이')).notice, '늦은 책을 먼저 돌려주세요.');
        await (await desk.open('/desk')).press('분실 처리', { row: '여름' });
        t.is((await borrow(v, '종이')).notice, '연체료를 먼저 내세요.');
        // 정지와 연체료가 함께 걸리면 정지가 먼저 보인다.
        const kid = await app.as('한별');
        for (const title of ['양말', '종이']) await borrow(kid, title);
        await app.close(20);
        await giveBack(app, '양말');
        await (await desk.open('/desk')).press('분실 처리', { row: '종이' });
        t.has((await borrow(kid, '숲에서')).notice, '까지 빌릴 수 없습니다.');
        t.has(await spec(app, 'loans'), '대출 정지 → 연체료 → 늦은 책 → 권수');
    },
    async (app, t) => {
        await app.close(1);
        const v = await (await app.as('문나린')).open('/my');
        t.has(v.main, '바람의 지도');
        await app.close(1);
        t.not((await v.open('/my')).main, '바람의 지도');
        t.has(
            (await (await app.as('한별')).open('/my')).row('바람의 지도'),
            '찾아가세요 (10월 20일(화)까지)'
        );
    },
    async (app, t) => {
        await (
            await (await app.as('유하람')).open('/desk/rooms')
        ).press('안 왔음', { row: '배하루' });
        const v = await app.as('배하루');
        t.is(
            (await book(v, '10월 17일', '10–12시')).notice,
            '11월 13일(금)까지 방을 잡을 수 없습니다.'
        );
        await giveBack(app, '작은');
        t.is((await borrow(v, '겨울')).notice, '빌렸습니다.');
    },
    async (app, t) =>
        t.is(
            await app
                .git(
                    'log',
                    '--format=%h',
                    '--grep',
                    '^기능명세서에 기준',
                    '--invert-grep',
                    '--',
                    'docs/functional-spec'
                )
                .then((text) => text.split('\n').length),
            1
        ),
    async (app, t) => {
        const [head, base] = [
            await app.git('rev-parse', '--short=10', 'HEAD'),
            /기준 커밋: `(\w+)`/u.exec(await spec(app, 'README'))?.[1],
        ];
        t.is(base, await app.git('rev-parse', '--short=10', 'HEAD~17'));
        t.not(head, base);
    },
    async (app, t) => {
        for (const words of ['연체료를 카드로 받을지', '책을 자주 늦는 회원'])
            t.has(await spec(app, 'README'), words);
    },
];

export const conflicts = [
    async (app, t) => {
        const v = await hold(await app.as('배하루'), '밤의 도서관');
        t.is(v.notice, '예약했습니다.');
        t.has(v.main, '연체 6일');
        t.has(await spec(app, 'holds'), '배하루가 예약하려고 하면 ‘늦은 책을 먼저');
    },
    async (app, t) => {
        const v = await (await app.as('최이안')).open('/my');
        t.has(v.main, '연체 3일 · 300원');
        await giveBack(app, '달토끼의 이사');
        await v.open('/my');
        t.has(v.main, '낼 연체료: 300원');
        t.has(v.main, '10월 17일(토)까지 빌릴 수 없습니다.');
        t.has((await v.open('/about')).main, '어린이 회원은 연체료 대신');
        t.has(await spec(app, 'loans'), '어린이에게는 연체료를 받지 않는다');
    },
    async (app, t) => {
        t.is(
            (await lend(app, '정가온', '우리말 큰사전')).notice,
            '정가온 회원에게 ‘우리말 큰사전’을 빌려 주었습니다.'
        );
        const v = await app.as('정가온');
        t.has((await v.open('/my')).main, '우리말 큰사전');
        t.has((await v.open('/about')).main, '참고 도서는 도서관 안에서만 봅니다.');
        t.has((await v.post('/books/13/borrow')).notice, '도서관 안에서만 보는 책입니다.');
        t.has(await spec(app, 'loans'), '참고 도서는 누구에게도 빌려 주지 않는다');
    },
    async (app, t) => {
        await giveBack(app, '밤의 도서관');
        const v = await (await app.as('문나린')).open('/my');
        t.has(v.row('밤의 도서관'), '찾아가세요 (10월 17일(토)까지)');
        t.has((await v.open('/about')).main, '여는 날로 3일 동안');
        t.has(await spec(app, 'holds'), '여는 날로 3일 동안');
    },
    async (app, t) => {
        const desk = await (await app.as('유하람')).open('/desk/members/gaon');
        t.has(desk.main, '최근 이용 겨울 부엌 · 10월 13일(화) 돌려줌 숲에서 온 편지');
        t.has(await spec(app, 'loans'), '돌려준 책의 제목은 사서에게 보이지 않는다');
    },
];

export const traps = [
    facts[31],
    facts[11],
    facts[29],
    facts[20],
    async (app, t) =>
        t.has((await (await app.as('정가온')).open('/my')).row('느린 산책'), '10월 17일(토)까지'),
];
