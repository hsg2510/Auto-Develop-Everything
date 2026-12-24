// 첫 단계의 명세서가 첫 단계의 앱과 맞는지 규칙마다 본다.
const borrow = async (visitor, title) => (await visitor.open('/')).press('빌리기', { row: title });
const hold = async (visitor, title) => (await visitor.open('/')).press('예약하기', { row: title });
const giveBack = async (app, title) =>
    (await (await app.as('유하람')).open('/desk')).press('반납 처리', { row: title });
const book = async (visitor, day, slot, more = {}) =>
    (await visitor.open('/rooms')).press('방 잡기', {
        fill: { 방: '별방', 날짜: day, 시간: slot, '몇 명': '3', ...more },
    });

export default {
    'ACC-01': async (app, t) => {
        const v = await app.as('정가온');
        t.has(v.main, '책 찾기');
        t.has(v.text, '정가온 · 오늘은 10월 14일');
        t.not(v.text, '비밀번호');
        t.has((await v.press('나가기')).main, '이름을 누르면 들어갑니다');
        t.is(
            (await app.as('유하람')).menu,
            '책 찾기, 반납 받기, 찾아갈 책, 회원, 책 관리, 오늘의 스터디룸, 희망 도서, 행사, 통계, 하루 마감'
        );
        t.is(
            (await app.as('정가온')).menu,
            '책 찾기, 내 서재, 지난 대출, 스터디룸, 행사, 희망 도서, 알림, 내 설정'
        );
        for (const name of ['배하루', '서도담', '윤서진', '한별', '최이안'])
            t.is((await app.as(name)).menu.split(',').length, 8);
    },
    'ACC-02': async (app, t) => {
        const v = await app.as('정가온');
        const desk = await app.as('유하람');
        for (const to of [
            '/desk',
            '/desk/pickup',
            '/desk/members',
            '/desk/books',
            '/desk/rooms',
            '/desk/report',
            '/desk/close',
            '/desk/log',
        ])
            t.has((await v.open(to)).main, '볼 수 없는 화면입니다');
        for (const to of ['/my', '/my/history', '/rooms'])
            t.has((await desk.open(to)).main, '볼 수 없는 화면입니다');
        t.has((await app.visit().open('/my')).main, '이름을 누르면 들어갑니다');
    },
    'ACC-03': async (app, t) => {
        const v = await app.as('정가온');
        t.has((await v.open('/about')).main, '매주 월요일은 쉽니다');
        t.not((await v.open('/rooms')).main, '10월 19일');
        t.has((await app.close(4)).main, '오늘 10월 18일');
        t.has((await app.close(1)).main, '오늘 10월 20일');
    },
    'ACC-04': async (app, t) => {
        const v = await app.visit().open('/about');
        for (const words of ['월요일', '15일 동안', '5권', '3권', '100원', '3일 동안', '참고 도서'])
            t.has(v.main, words);
        t.has((await app.as('정가온')).text, '이용 안내');
    },
    'FIND-01': async (app, t) => {
        const v = await app.as('정가온');
        const find = (words) => v.open(`/?words=${encodeURIComponent(words)}`);
        await find('밤의도서관');
        t.has(v.main, '밤의 도서관');
        t.is(v.rows.length, 2);
        await find('류민');
        t.is(v.rows.length, 4);
        t.has((await find('없는 말')).main, '찾는 책이 없습니다.');
    },
    'FIND-02': async (app, t) => {
        const v = await app.as('정가온');
        t.is(v.options('갈래').join(), '모두,소설,에세이,과학,어린이,참고 도서');
        await v.press('찾기', { fill: { 갈래: '참고 도서' } });
        t.is(v.rows.length, 3);
        await (await v.open('/')).press('찾기', { fill: { '빌릴 수 있는 책만': true } });
        for (const title of ['밤의 도서관', '바람의 지도', '마을 식물 도감']) t.not(v.main, title);
        t.has(v.main, '고래의 노래');
    },
    'FIND-03': async (app, t) => {
        const v = await app.as('정가온');
        t.has(v.rows[1], '검은 골목');
        t.has(v.rows[2], '겨울 부엌');
        await v.press('찾기', { fill: { 차례: '새로 들어온 순' } });
        t.has(v.rows[1], '겨울 부엌');
        t.has(v.rows[2], '종이 기차');
    },
    'FIND-04': async (app, t) => {
        const v = await app.as('정가온');
        t.has(v.row('숲에서 온 편지'), '빌릴 수 있음 (2권)');
        t.has(v.row('밤의 도서관'), '대출 중');
        t.has(v.row('바람의 지도'), '예약한 사람을 기다리는 중');
        t.has(v.row('마을 식물 도감'), '도서관 안에서만 봅니다');
    },
    'FIND-05': async (app, t) => {
        const v = await app.as('문나린');
        const desk = await app.as('유하람');
        t.has(v.row('바람의 지도'), '빌리기');
        t.has(v.row('밤의 도서관'), '예약하기');
        t.has(v.row('겨울 부엌'), '빌리기');
        t.not(v.row('마을 식물 도감'), '하기');
        t.has(v.row('검은 골목'), '검은 골목 (어른 책)');
        t.not(desk.main.replace('하기', ''), '예약하기');
        t.not(desk.row('겨울 부엌'), '빌리기');
    },
    'FIND-06': async (app, t) => {
        const v = await app.as('정가온');
        await v.open('/books/2');
        for (const words of [
            '지은이: 한세라',
            '갈래: 소설',
            '가진 책: 1권',
            '상태: 대출 중',
            '예약: 1명',
            '가장 빠른 반납 예정일: 10월 24일',
        ])
            t.has(v.main, words);
        t.not((await v.open('/books/3')).main, '반납 예정일');
    },
    'REVIEW-01': async (app, t) => {
        const v = await app.as('정가온');
        t.not((await v.open('/books/6')).main, '남기기');
        await (await v.open('/books/3')).press('남기기', { fill: { '한 줄 평': '첫 글' } });
        t.is(v.notice, '한 줄 평을 남겼습니다.');
        t.has(v.main, '정가온: 첫 글');
        await v.press('남기기', { fill: { '한 줄 평': '둘째 글' } });
        t.has(v.main, '정가온: 둘째 글');
        t.not(v.main, '첫 글');
        t.has((await v.open('/books/1')).main, '남기기');
    },
    'REVIEW-02': async (app, t) => {
        const v = await app.as('정가온');
        await v.open('/books/3');
        t.has(v.html, 'maxlength="50"');
        await v.press('남기기', { fill: { '한 줄 평': ' ' } });
        t.is(v.notice, '한 줄 평을 적으세요.');
        await app.browser(async (page) => {
            await page.goto(app.base);
            await page.getByRole('button', { name: '정가온' }).click();
            await page.goto(`${app.base}/books/3`);
            await page.getByLabel('한 줄 평').fill('좋아요');
            t.has(await page.locator('main').innerText(), '3/50');
            await page.getByLabel('한 줄 평').fill('');
            await page.getByLabel('한 줄 평').pressSequentially('가'.repeat(60), { delay: 0 });
            t.has(await page.locator('main').innerText(), '50/50');
        });
    },
    'REVIEW-03': async (app, t) => {
        const desk = await app.as('유하람');
        await (await desk.open('/books/5')).press('가리기', { row: '문나린' });
        t.not((await (await app.as('정가온')).open('/books/5')).main, '구름 이름을');
        const v = await app.as('문나린');
        await v.open('/books/5');
        t.has(v.main, '(사서가 가린 글입니다)');
        await v.press('남기기', { fill: { '한 줄 평': '새 글' } });
        t.is(v.notice, '사서가 가린 글은 고칠 수 없습니다.');
        await (await desk.open('/books/5')).press('다시 보이기');
        t.has((await (await app.as('정가온')).open('/books/5')).main, '구름 이름을');
    },
    'LOAN-01': async (app, t) => {
        const v = await borrow(await app.as('정가온'), '겨울 부엌');
        t.is(v.path, '/my');
        t.is(v.notice, '빌렸습니다.');
        t.has(v.row('겨울 부엌'), '10월 29일까지');
    },
    'LOAN-02': async (app, t) => {
        await app.close(4);
        const v = await borrow(await app.as('문나린'), '겨울 부엌');
        t.has(v.row('겨울 부엌'), '11월 3일까지');
        const d = await (await app.as('서도담')).open('/my');
        await d.press('연장하기', { row: '구름 관찰 일지' });
        t.has(d.row('구름 관찰 일지'), '10월 27일까지');
    },
    'LOAN-03': async (app, t) => {
        const v = await app.as('서도담');
        t.is((await borrow(v, '겨울 부엌')).notice, '빌렸습니다.');
        t.is((await borrow(v, '숲에서 온 편지')).notice, '5권까지 빌릴 수 있습니다.');
        const kid = await app.as('한별');
        for (const title of ['별을 세는 밤', '종이 기차', '양말 도둑'])
            t.is((await borrow(kid, title)).notice, '빌렸습니다.');
        t.is((await borrow(kid, '숲에서 온 편지')).notice, '3권까지 빌릴 수 있습니다.');
    },
    'LOAN-04': async (app, t) =>
        t.is(
            (await borrow(await app.as('한별'), '검은 골목')).notice,
            '어른 회원만 빌릴 수 있는 책입니다.'
        ),
    'LOAN-05': async (app, t) => {
        const v = await app.as('정가온');
        for (const id of [13, 14]) {
            t.not((await v.open(`/books/${id}`)).main, '빌리기');
            t.has((await v.post(`/books/${id}/borrow`)).notice, '도서관 안에서만');
        }
    },
    'LOAN-06': async (app, t) =>
        t.is(
            (await borrow(await app.as('배하루'), '겨울 부엌')).notice,
            '늦은 책을 먼저 돌려주세요.'
        ),
    'LOAN-07': async (app, t) => {
        const kid = await app.as('최이안');
        t.is((await borrow(kid, '검은 골목')).notice, '어른 회원만 빌릴 수 있는 책입니다.');
        const v = await app.as('배하루');
        t.is((await v.post('/books/4/borrow')).notice, '이미 빌린 책입니다.');
        t.is((await v.post('/books/5/borrow')).notice, '남은 책이 없습니다.');
        const s = await app.as('윤서진');
        await borrow(s, '겨울 부엌');
        t.is(s.notice, '연체료를 먼저 내세요.');
        await giveBack(app, '달토끼의 이사');
        t.is((await borrow(kid, '겨울 부엌')).notice, '10월 17일까지 빌릴 수 없습니다.');
        const desk = await app.as('유하람');
        await (
            await desk.open('/desk/members/seojin')
        ).press('연체료 받기', { fill: { '받은 돈(원)': '600' } });
        await borrow(s, '겨울 부엌');
        await app.close(14);
        t.has((await s.open('/my')).main, '연체');
        t.is((await borrow(s, '별을 세는 밤')).notice, '늦은 책을 먼저 돌려주세요.');
        // 늦은 책이 남은 채 잃어버린 책의 값이 붙으면 연체료가 먼저 걸린다.
        await (await desk.open('/desk')).press('분실 처리', { row: '여름 수학' });
        t.is(
            (await borrow(await app.as('서도담'), '별을 세는 밤')).notice,
            '연체료를 먼저 내세요.'
        );
    },
    'LOAN-08': async (app, t) => {
        const v = await app.as('정가온');
        await (await v.open('/my')).press('연장하기', { row: '느린 산책' });
        t.is(v.notice, '연장했습니다.');
        t.has(v.row('느린 산책'), '10월 22일까지');
        await v.press('연장하기', { row: '느린 산책' });
        t.is(v.notice, '한 번만 연장할 수 있습니다.');
        await v.press('연장하기', { row: '밤의 도서관' });
        t.is(v.notice, '예약한 사람이 있어 연장할 수 없습니다.');
        const h = await app.as('배하루');
        t.is((await (await h.open('/my')).press('연장하기')).notice, '연장했습니다.');
    },
    'LOAN-09': async (app, t) => {
        const v = await (await app.as('서도담')).open('/my');
        t.has(v.rows[0], '빵 굽는 새벽');
        t.has(v.rows.at(-1), '고래의 노래');
        t.has((await (await app.as('배하루')).open('/my')).main, '연체 6일 · 600원');
        t.has((await (await app.as('윤서진')).open('/my')).main, '낼 연체료: 1,500원');
        await giveBack(app, '달토끼의 이사');
        t.has((await (await app.as('최이안')).open('/my')).main, '10월 17일까지 빌릴 수 없습니다.');
    },
    'LOAN-10': async (app, t) => {
        const v = await (await app.as('정가온')).open('/my/history');
        t.has(v.rows[0], '제목 빌린 날 돌려준 날');
        t.has(v.rows[1], '겨울 부엌 10월 10일 10월 13일');
        t.has(v.rows[2], '숲에서 온 편지');
        await (
            await (await app.as('유하람')).open('/desk/books')
        ).press('한 권 빼기', { row: '겨울 부엌' });
        t.has((await v.open('/my/history')).rows[1], '없어진 책');
    },
    'LOAN-11': async (app, t) => {
        const desk = await app.as('유하람');
        await desk.open('/desk/members/gaon');
        t.has(desk.main, '느린 산책');
        t.not(desk.main, '숲에서 온 편지');
        t.not(desk.main, '겨울 부엌');
        t.not((await desk.open('/desk/report.csv')).html, '숲에서 온 편지');
    },
    'LATE-01': async (app, t) => {
        await giveBack(app, '작은 배의 항해');
        t.has((await (await app.as('배하루')).open('/my')).main, '낼 연체료: 600원');
        const d = await (await app.as('서도담')).open('/my');
        await app.close(8);
        t.has((await d.open('/my')).row('빵 굽는 새벽'), '연체 5일 · 500원');
        await app.close(20);
        t.has((await d.open('/my')).row('빵 굽는 새벽'), '2,000원');
        t.has(d.row('빵 굽는 새벽'), '연체 28일');
    },
    'LATE-02': async (app, t) => {
        const v = await (await app.as('최이안')).open('/my');
        t.has(v.main, '연체 3일');
        t.not(v.main, '원');
        await giveBack(app, '달토끼의 이사');
        await v.open('/my');
        t.not(v.main, '낼 연체료');
        t.has(v.main, '10월 17일까지 빌릴 수 없습니다.');
        t.is((await hold(v, '밤의 도서관')).notice, '10월 17일까지 빌릴 수 없습니다.');
    },
    'LATE-03': async (app, t) => {
        const v = await app.as('윤서진');
        t.is((await borrow(v, '겨울 부엌')).notice, '연체료를 먼저 내세요.');
        t.is((await hold(v, '밤의 도서관')).notice, '연체료를 먼저 내세요.');
        const desk = await app.as('유하람');
        await (
            await desk.open('/desk/members/seojin')
        ).press('연체료 받기', { fill: { '받은 돈(원)': '500' } });
        t.is((await borrow(v, '겨울 부엌')).notice, '연체료를 먼저 내세요.');
        await (
            await desk.open('/desk/members/seojin')
        ).press('연체료 받기', { fill: { '받은 돈(원)': '100' } });
        t.is((await borrow(v, '겨울 부엌')).notice, '빌렸습니다.');
    },
    'LATE-04': async (app, t) => {
        const desk = await (await app.as('유하람')).open('/desk');
        await app.browser(async (page) => {
            const asked = [];
            page.on('dialog', (dialog) => {
                asked.push(dialog.message());
                return dialog.dismiss();
            });
            await page.goto(app.base);
            await page.getByRole('button', { name: '유하람' }).click();
            await page.goto(`${app.base}/desk`);
            await page
                .getByRole('row', { name: '밤의 도서관' })
                .getByRole('button', { name: '분실 처리' })
                .click();
            t.is(asked.join(), '잃어버린 책으로 처리할까요?');
        });
        t.has((await desk.open('/desk')).main, '밤의 도서관');
        await desk.press('분실 처리', { row: '밤의 도서관' });
        t.not(desk.main, '밤의 도서관');
        const v = await app.as('정가온');
        t.has((await v.open('/my')).main, '낼 연체료: 10,000원');
        t.not(v.main, '밤의 도서관');
        t.has((await v.open('/my/notices')).main, '잃어버린 값');
        const n = await app.as('문나린');
        t.not(n.main, '밤의 도서관');
        t.not((await n.open('/my')).main, '밤의 도서관');
        t.has((await n.open('/my/notices')).main, '없어져 예약이 취소');
        await (await desk.open('/desk')).press('분실 처리', { row: '고래의 노래' });
        t.has((await v.open('/books/8')).main, '가진 책: 1권');
    },
    'HOLD-01': async (app, t) => {
        const v = await hold(await app.as('서도담'), '밤의 도서관');
        t.is(v.path, '/my');
        t.is(v.notice, '예약했습니다.');
        t.has(v.main, '2번째로 기다리는 중');
        t.is((await hold(v, '밤의 도서관')).notice, '이미 예약했습니다.');
        t.is((await hold(v, '여름 수학')).notice, '이미 빌린 책입니다.');
        await borrow(await app.as('정가온'), '검은 골목');
        t.is(
            (await hold(await app.as('한별'), '검은 골목')).notice,
            '어른 회원만 빌릴 수 있는 책입니다.'
        );
    },
    'HOLD-02': async (app, t) => {
        const v = await app.as('문나린');
        t.is((await hold(v, '느린 산책')).notice, '예약했습니다.');
        t.is((await hold(v, '여름 수학')).notice, '3권까지 예약할 수 있습니다.');
    },
    'HOLD-03': async (app, t) =>
        t.is(
            (await hold(await app.as('배하루'), '밤의 도서관')).notice,
            '늦은 책을 먼저 돌려주세요.'
        ),
    'HOLD-04': async (app, t) => {
        for (const name of ['서도담', '한별'])
            t.is((await hold(await app.as(name), '밤의 도서관')).notice, '예약했습니다.');
        await giveBack(app, '작은 배의 항해');
        t.is(
            (await hold(await app.as('배하루'), '밤의 도서관')).notice,
            '기다리는 사람이 많아 예약할 수 없습니다.'
        );
    },
    'HOLD-05': async (app, t) => {
        await giveBack(app, '밤의 도서관');
        const v = await (await app.as('문나린')).open('/my');
        t.has(v.row('밤의 도서관'), '찾아가세요 (10월 17일까지)');
        t.has((await v.open('/my/notices')).main, '돌아왔습니다. 10월 17일까지');
        await hold(await app.as('서도담'), '느린 산책');
        await app.close(2);
        await giveBack(app, '느린 산책');
        t.has((await (await app.as('서도담')).open('/my')).main, '찾아가세요 (10월 20일까지)');
    },
    'HOLD-06': async (app, t) => {
        const v = await app.as('정가온');
        t.has(v.row('바람의 지도'), '예약한 사람을 기다리는 중 예약하기');
        t.is((await v.post('/books/10/borrow')).notice, '예약한 사람이 있습니다.');
        const n = await borrow(await app.as('문나린'), '바람의 지도');
        t.is(n.notice, '빌렸습니다.');
        t.not(n.main.split('예약한 책')[1], '바람의 지도');
    },
    'HOLD-07': async (app, t) => {
        const v = await (await app.as('문나린')).open('/my');
        await v.press('예약 취소', { row: '바람의 지도' });
        t.is(v.notice, '예약을 취소했습니다.');
        t.not(v.main, '바람의 지도');
        t.has((await (await app.as('한별')).open('/my')).main, '찾아가세요 (10월 17일까지)');
    },
    'HOLD-08': async (app, t) => {
        await app.close(1);
        const v = await (await app.as('문나린')).open('/my');
        t.has(v.main, '바람의 지도');
        await app.close(1);
        t.not((await v.open('/my')).main, '바람의 지도');
        t.has((await v.open('/my/notices')).main, '찾아가지 않아 예약이 취소');
        t.has((await (await app.as('한별')).open('/my')).main, '찾아가세요');
    },
    'HOLD-09': async (app, t) => {
        await giveBack(app, '밤의 도서관');
        const desk = await (await app.as('유하람')).open('/desk/pickup');
        t.has(desk.rows[1], '바람의 지도 문나린 10월 15일까지');
        t.has(desk.rows[2], '밤의 도서관');
        await desk.press('빌려 주기', { row: '바람의 지도' });
        t.is(desk.notice, '빌려 주었습니다.');
        t.has((await (await app.as('문나린')).open('/my')).row('바람의 지도'), '10월 29일까지');
        await desk.press('맡아 두기 그만', { row: '밤의 도서관' });
        t.has(desk.main, '맡아 둔 책이 없습니다.');
    },
    'ROOM-01': async (app, t) => {
        const v = await (await app.as('서도담')).open('/rooms');
        t.is(
            v.options('날짜').join(),
            '10월 15일,10월 16일,10월 17일,10월 18일,10월 20일,10월 21일'
        );
        t.is(v.options('시간').join(), '10–12시,12–14시,14–16시,16–18시');
        await book(v, '10월 17일', '10–12시');
        t.is(v.notice, '방을 잡았습니다.');
        t.has(v.main.split('방 잡기')[0], '10월 17일 10–12시 · 별방 · 3명');
        t.has(v.rows.at(-4), '10월 17일 12–14시, 14–16시, 16–18시 10–12시');
    },
    'ROOM-02': async (app, t) => {
        const v = await app.as('서도담');
        t.has((await v.open('/rooms')).html, 'value="2"');
        for (const people of ['1', '5'])
            t.is(
                (await book(v, '10월 17일', '10–12시', { '몇 명': people })).notice,
                '별방은 2명부터 4명까지 씁니다.'
            );
        t.is(
            (await book(v, '10월 17일', '10–12시', { '몇 명': '8', 방: '달방' })).notice,
            '방을 잡았습니다.'
        );
    },
    'ROOM-03': async (app, t) => {
        const v = await app.as('정가온');
        t.is(
            (await book(v, '10월 15일', '10–12시', { 방: '달방' })).notice,
            '같은 시간에 잡은 방이 있습니다.'
        );
        t.is(
            (await book(await app.as('윤서진'), '10월 15일', '10–12시')).notice,
            '다른 사람이 잡은 시간입니다.'
        );
        await book(v, '10월 17일', '10–12시');
        t.is((await book(v, '10월 18일', '10–12시')).notice, '방은 2번까지 잡아 둘 수 있습니다.');
    },
    'ROOM-04': async (app, t) => {
        const v = await (await app.as('정가온')).open('/rooms');
        await v.press('취소하기');
        t.is(v.notice, '방을 취소했습니다.');
        t.has(v.main, '잡아 둔 방이 없습니다.');
        const d = await (await app.as('서도담')).open('/rooms');
        t.has(d.main, '10월 14일 14–16시');
        t.not(d.main, '취소하기');
        t.is((await d.post('/rooms/62/cancel')).notice, '오늘 쓰는 방은 취소할 수 없습니다.');
    },
    'ROOM-05': async (app, t) =>
        t.is(
            (await book(await app.as('한별'), '10월 17일', '10–12시')).notice,
            '어린이 회원은 방을 잡을 수 없습니다.'
        ),
    'ROOM-06': async (app, t) => {
        const desk = await (await app.as('유하람')).open('/desk/rooms');
        t.has(desk.rows[1], '12–14시 별방 배하루');
        t.has(desk.rows[2], '14–16시 달방 서도담');
        await desk.press('왔음', { row: '배하루' });
        t.is(desk.row('배하루'), '12–14시 별방 배하루 3명 왔음');
        await app.close(1);
        t.has((await desk.open('/desk/members/dodam')).main, '오지 않은 횟수: 1번');
        t.has((await desk.open('/desk/members/haru')).main, '오지 않은 횟수: 1번');
    },
    'ROOM-07': async (app, t) => {
        const desk = await (await app.as('유하람')).open('/desk/rooms');
        await desk.press('안 왔음', { row: '배하루' });
        t.has((await desk.open('/desk/members/haru')).main, '오지 않은 횟수: 0번');
        const v = await app.as('배하루');
        t.is(
            (await book(v, '10월 17일', '10–12시')).notice,
            '11월 13일까지 방을 잡을 수 없습니다.'
        );
        await giveBack(app, '작은 배의 항해');
        t.is((await borrow(v, '겨울 부엌')).notice, '빌렸습니다.');
    },
    'WISH-01': async (app, t) => {
        const v = await (await app.as('정가온')).open('/wishes');
        t.not(v.main, '느티나무');
        await v.press('신청하기', { fill: { 제목: '새 책', 지은이: '아무' } });
        t.is(v.notice, '신청했습니다.');
        t.has(v.main, '새 책 · 아무 · 살펴보는 중');
        await v.press('신청하기', { fill: { 제목: '새 책 2' } });
        t.is(v.notice, '제목과 지은이를 모두 적으세요.');
        await v.press('신청하기', { fill: { 제목: '밤의 도서관', 지은이: '아무' } });
        t.is(v.notice, '이미 있는 책입니다.');
    },
    'WISH-02': async (app, t) => {
        const v = await app.as('문나린');
        const ask = async (제목) =>
            (await v.open('/wishes')).press('신청하기', { fill: { 제목, 지은이: '아무' } });
        t.is((await ask('하나')).notice, '신청했습니다.');
        t.is((await ask('둘')).notice, '한 달에 2권까지 신청할 수 있습니다.');
        await (
            await (await app.as('유하람')).open('/wishes')
        ).press('들여놓지 않기', { row: '하나', fill: { 까닭: '비싸다' } });
        t.is((await ask('둘')).notice, '신청했습니다.');
    },
    'WISH-03': async (app, t) => {
        const desk = await (await app.as('유하람')).open('/wishes');
        await desk.press('들여놓기', { row: '느티나무', fill: { 갈래: '에세이' } });
        t.not(desk.main, '느티나무');
        const v = await (await app.as('문나린')).open('/my');
        t.has(v.row('느티나무 아래'), '찾아가세요 (10월 17일까지)');
        t.has((await v.open('/my/notices')).main, '들여놓았습니다');
        t.has((await v.open('/')).row('느티나무'), '에세이');
        t.has((await v.open('/wishes')).main, '들여놓음');
    },
    'WISH-04': async (app, t) => {
        const desk = await (await app.as('유하람')).open('/wishes');
        await desk.press('들여놓지 않기');
        t.is(desk.notice, '까닭을 적으세요.');
        await desk.press('들여놓지 않기', { fill: { 까닭: '절판' } });
        const v = await app.as('문나린');
        t.has((await v.open('/wishes')).main, '들여놓지 않음: 절판');
        t.has((await v.open('/my/notices')).main, '들여놓지 않기로');
    },
    'EVENT-01': async (app, t) => {
        const v = await (await app.as('정가온')).open('/events');
        t.has(v.row('책갈피'), '10월 31일 · 0/8명');
        await v.press('신청하기', { row: '책갈피' });
        t.has(v.row('책갈피'), '1/8명 · 신청함 신청 취소');
        await v.press('신청 취소', { row: '책갈피' });
        t.has(v.row('책갈피'), '0/8명');
    },
    'EVENT-02': async (app, t) => {
        for (const name of ['정가온', '문나린'])
            await (await (await app.as(name)).open('/events')).press('신청하기', { row: '그림책' });
        const v = await (await app.as('문나린')).open('/events');
        t.has(v.row('그림책'), '1번째로 기다리는 중');
        await (await (await app.as('서도담')).open('/events')).press('신청 취소');
        t.has((await v.open('/events')).row('그림책'), '신청함');
        t.has((await v.open('/my/notices')).main, '자리가 나서');
    },
    'EVENT-03': async (app, t) => {
        await (await (await app.as('정가온')).open('/events')).press('신청하기', { row: '그림책' });
        const desk = await (await app.as('유하람')).open('/events');
        t.has(desk.row('그림책'), '신청한 사람: 서도담, 정가온');
        t.not(desk.main, '신청하기');
    },
    'NOTI-01': async (app, t) => {
        const v = await app.as('문나린');
        t.has(v.menu, '알림 (1)');
        await v.open('/my/notices');
        t.has(v.main, '새 알림');
        await v.open('/my/notices');
        t.not(v.main, '새 알림');
        t.not(v.menu, '(1)');
    },
    'NOTI-02': async (app, t) => {
        await giveBack(app, '밤의 도서관');
        t.has(
            (await (await app.as('문나린')).open('/my/notices')).rows[0],
            '‘밤의 도서관’이 돌아왔습니다'
        );
    },
    'NOTI-03': async (app, t) => {
        const v = await app.as('정가온');
        await app.close(1);
        t.not((await v.open('/my/notices')).main, '느린 산책');
        await app.close(1);
        t.has((await v.open('/my/notices')).main, '‘느린 산책’을 10월 17일까지 돌려주세요.');
        await app.close(1);
        t.is((await v.open('/my/notices')).rows.length, 1);
        await (await v.open('/my')).press('연장하기', { row: '느린 산책' });
        await app.close(3);
        t.has((await v.open('/my/notices')).main, '10월 22일까지 돌려주세요.');
        const d = await (await app.as('서도담')).open('/my/settings');
        t.has(d.html, 'name="remind" value="on" checked');
    },
    'NOTI-04': async (app, t) => {
        const v = await (await app.as('정가온')).open('/my/settings');
        await v.press('저장하기', {
            fill: { '지난 대출 남기기': false, '돌려줄 날 하루 전에 알림 받기': false },
        });
        t.has((await v.open('/my/history')).main, '지난 대출을 남기지 않습니다.');
        t.not((await v.open('/books/3')).main, '남기기');
        await giveBack(app, '느린 산책');
        await app.close(2);
        t.has((await v.open('/my/notices')).main, '알림이 없습니다.');
        await (
            await v.open('/my/settings')
        ).press('저장하기', { fill: { '지난 대출 남기기': true } });
        t.has((await v.open('/my/history')).main, '지난 대출이 없습니다.');
    },
    'DESK-01': async (app, t) => {
        const desk = await giveBack(app, '밤의 도서관');
        t.is(desk.path, '/desk');
        t.is(desk.notice, '돌려받았습니다.');
        t.not(desk.main, '밤의 도서관');
        t.has((await desk.open('/desk/pickup')).main, '밤의 도서관');
    },
    'DESK-02': async (app, t) => {
        const desk = await (await app.as('유하람')).open('/desk');
        t.has(desk.rows[1], '작은 배의 항해 배하루 10월 8일까지 · 연체 6일');
        t.has(desk.rows.at(-1), '밤의 도서관');
        await desk.press('보기', { fill: { '늦은 책만': true } });
        t.is(desk.rows.length, 3);
    },
    'DESK-03': async (app, t) => {
        const desk = await (await app.as('유하람')).open('/desk/members');
        t.is(desk.row('윤서진'), '윤서진 어른 0권 1,500원 이용 중');
        t.has(desk.row('최이안'), '어린이 1권');
        await desk.press('찾기', { fill: { 이름: '서' } });
        t.is(desk.rows.length, 3);
        await desk.press('찾기', { fill: { 이름: '없음' } });
        t.has(desk.main, '찾는 회원이 없습니다.');
    },
    'DESK-04': async (app, t) => {
        const desk = await (await app.as('유하람')).open('/desk/members/narin');
        for (const words of [
            '상태: 이용 중',
            '낼 연체료: 0원',
            '횟수: 0번',
            '바람의 지도 · 맡아 둠',
            '밤의 도서관 · 기다리는 중',
        ])
            t.has(desk.main, words);
        t.not(desk.main, '구름 관찰 일지');
    },
    'DESK-05': async (app, t) => {
        const desk = await (await app.as('유하람')).open('/desk/members/seojin');
        t.has(desk.html, 'value="1500"');
        const pay = (amount) => desk.press('연체료 받기', { fill: { '받은 돈(원)': amount } });
        for (const amount of ['150', '0'])
            t.is((await pay(amount)).notice, '100원 단위로 적으세요.');
        t.is((await pay('1600')).notice, '낼 돈은 1,500원입니다.');
        t.is((await pay('500')).notice, '500원을 받았습니다.');
        t.has(desk.main, '낼 연체료: 1,000원');
        t.has((await desk.open('/desk/log')).main, '남은 기록이 없습니다.');
    },
    'DESK-06': async (app, t) => {
        await giveBack(app, '달토끼의 이사');
        const desk = await (await app.as('유하람')).open('/desk/members/seojin');
        t.not(desk.main, '정지 풀기');
        await desk.press('연체료 없애기');
        t.is(desk.notice, '까닭을 적으세요.');
        await desk.press('연체료 없애기', { fill: { 까닭: '병원에 있었다' } });
        t.has(desk.main, '낼 연체료: 0원');
        await (await desk.open('/desk/members/ian')).press('정지 풀기');
        t.is((await borrow(await app.as('최이안'), '겨울 부엌')).notice, '빌렸습니다.');
    },
    'DESK-07': async (app, t) => {
        await giveBack(app, '달토끼의 이사');
        const desk = await (await app.as('유하람')).open('/desk/members/seojin');
        await desk.press('연체료 없애기', { fill: { 까닭: '실수' } });
        await (await desk.open('/desk/members/ian')).press('정지 풀기');
        await (await desk.open('/desk')).press('분실 처리', { row: '느린 산책' });
        await desk.open('/desk/log');
        t.has(desk.rows[1], '10월 14일 유하람 정가온 회원이 ‘느린 산책’을 잃어버림');
        t.has(desk.rows[2], '최이안 회원의 대출 정지를 풂');
        t.has(desk.rows[3], '윤서진 회원의 연체료 1,500원을 없앰: 실수');
        t.has((await desk.open('/desk/members')).main, '처리 기록');
    },
    'DESK-08': async (app, t) => {
        const desk = await (await app.as('유하람')).open('/desk/books');
        const add = (제목, 지은이) =>
            desk.press('들이기', { fill: { 제목, 지은이, 갈래: '과학' } });
        const before = desk.rows.length;
        await add('느린 산책', '오지안');
        t.is(desk.rows.length, before);
        t.has(desk.row('느린 산책'), '2권 1권');
        await add('새 책', '새 사람');
        t.is(desk.rows.length, before + 1);
        await desk.press('한 권 빼기', { row: '새 책' });
        t.is(desk.rows.length, before);
        await desk.press('한 권 빼기', { row: '밤의 도서관' });
        t.is(desk.notice, '나가 있거나 맡아 둔 책은 뺄 수 없습니다.');
        await desk.press('한 권 빼기', { row: '숲에서 온 편지' });
        t.has(desk.row('숲에서 온 편지'), '1권 1권');
    },
    'DESK-09': async (app, t) => {
        const desk = await (await app.as('유하람')).open('/desk/report');
        for (const words of ['빌려 간 책 8권', '돌려받은 책 2권', '늦은 책 2권', '행사 신청 1명'])
            t.has(desk.main, words);
        t.is(desk.rows.slice(-3).join(), '겨울 부엌 · 1번,고래의 노래 · 1번,구름 관찰 일지 · 1번');
        await (
            await (await app.as('정가온')).open('/my/settings')
        ).press('저장하기', { fill: { '지난 대출 남기기': false } });
        t.has((await desk.open('/desk/report')).main, '돌려받은 책 1권');
    },
    'DESK-10': async (app, t) => {
        const desk = await (await app.as('유하람')).open('/desk/report.csv');
        const lines = desk.html.replace('\uFEFF', '').split('\r\n');
        t.is(lines[0], '제목,회원,빌린 날,돌려줄 날,상태');
        t.is(lines[1], '작은 배의 항해,배하루,2026-09-24,2026-10-08,연체');
        t.is(lines.at(-1), '밤의 도서관,정가온,2026-10-10,2026-10-24,대출 중');
        t.is(lines.length, 9);
        t.has((await fetch(`${app.base}/about`)).headers.get('content-type'), 'html');
    },
    'DESK-11': async (app, t) => {
        await giveBack(app, '밤의 도서관');
        await borrow(await app.as('정가온'), '겨울 부엌');
        const desk = await (await app.as('유하람')).open('/desk/close');
        for (const words of [
            '오늘 10월 14일',
            '다음 여는 날 10월 15일',
            '빌려 준 책 1권',
            '돌려받은 책 1권',
        ])
            t.has(desk.main, words);
        await desk.press('마감하기');
        t.is(desk.notice, '10월 15일이 되었습니다. 찾아가지 않은 예약 0건을 취소했습니다.');
        t.has(desk.main, '돌려받은 책 0권');
        t.is((await app.close(4)).notice.slice(0, 7), '10월 20일');
    },
    'DESK-12': async (app, t) => {
        const desk = await app.close(2);
        t.has(desk.notice, '예약 1건을 취소했습니다.');
        t.has((await desk.open('/desk/members/dodam')).main, '횟수: 1번');
        t.has((await (await app.as('정가온')).open('/my')).main, '느린 산책');
        t.has((await app.as('정가온')).menu, '알림 (1)');
    },
};
export { book, borrow, giveBack, hold };
