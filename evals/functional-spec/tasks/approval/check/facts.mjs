/* eslint-disable unicorn/no-await-expression-member -- 화면을 열고 한 곳만 보는 확인이 이어진다. */
import assert from 'node:assert/strict';

const { equal, ok, match, doesNotMatch } = assert;
const hidden = '볼 수 없는 신청입니다';
const why = { reason: '이유를 적었습니다' };
const big = '4,000,000';

/** 지출을 내고 팀장까지 승인한다. 영업팀은 아무도 자리를 비우지 않았다. */
async function led(app, form, kind = 'expense') {
    const nari = await app.as('nari');
    const taeho = await app.as('taeho');
    const id = await nari.ask(kind, form);
    const page = await taeho.decide(id, 'approve');
    return { id, nari, taeho, page };
}

export const facts = [
    async (app) => {
        equal(
            (await led(app, { vendor: '가게가', amount: '500000' })).page.value('상태'),
            '지급 대기'
        );
        equal(
            (await led(app, { vendor: '가게나', amount: '500010' })).page.value('상태'),
            '재무 검토 중'
        );
    },
    async (app) => {
        const nari = await app.as('nari');
        equal(
            (
                await nari.open(
                    await nari.ask('expense', {
                        vendor: '가가',
                        amount: '2000010',
                        overReason: '전시 준비에 꼭 필요합니다',
                    })
                )
            ).steps,
            '팀장 본부장 재무'
        );
        const doyun = await app.as('doyun');
        equal(
            (await doyun.open(await doyun.ask('expense', { amount: '1500000' }))).steps,
            '팀장 재무'
        );
    },
    async (app) => {
        const { page } = await led(app, { base: '0' }, 'trip');
        equal(page.value('상태'), '재무 검토 중');
        equal(page.value('신청 금액'), '60,000원');
    },
    async (app) => {
        const nari = await app.as('nari');
        const steps = async (form) => (await nari.open(await nari.ask('trip', form))).steps;
        equal(await steps({ base: '0', place: 'abroad' }), '팀장 본부장 재무');
        equal(await steps({ base: '940000' }), '팀장 재무');
        const doyun = await app.as('doyun');
        equal(
            (await doyun.open(await doyun.ask('trip', { base: '940010' }))).steps,
            '팀장 본부장 재무'
        );
    },
    async (app) => {
        const { id, page } = await led(app, { amount: '100000' }, 'card');
        equal(page.value('상태'), '정산 완료');
        ok(!(await (await app.as('mina')).get('/payments')).text.includes('시험 카드'));
        ok(!(await (await app.as('mina')).open(id)).has('지급'));
    },
    async (app) => {
        const taeho = await app.as('taeho');
        const id = await taeho.ask('expense', { amount: '500000' });
        const sora = await app.as('sora');
        equal((await sora.open(id)).steps, '본부장');
        equal((await sora.decide(id, 'approve')).value('상태'), '지급 대기');
    },
    async (app) => {
        const sua = await app.as('sua');
        const page = await sua.open(19);
        match(page.text, /세 번 반려되어 더 제출할 수 없습니다/u);
        ok(
            !page.has('다시 제출') &&
                !page.text.includes('고치기') &&
                page.has('복사해서 새로 쓰기')
        );
        equal((await sua.get('/requests/19/edit')).text.slice(0, 13), '고칠 수 없는 신청입니다');
        equal((await sua.open(8)).has('다시 제출'), true);
    },
    async (app) => {
        for (const id of ['seojun', 'hyunsu', 'eunbi'])
            ok((await (await app.as(id)).open(15)).text.startsWith(hidden));
        equal((await (await app.as('haneul')).open(15)).value('상태'), '작성 중');
    },
    async (app) => {
        const eunbi = await app.as('eunbi');
        for (const to of ['/new', '/new/expense', '/inbox', '/payments'])
            ok((await eunbi.get(to)).text.startsWith('볼 수 없는 화면입니다'));
        const page = await eunbi.open(1);
        ok(!page.has('승인') && page.value('상태') === '팀장 검토 중');
        equal((await eunbi.post('/requests/1/approve')).notice, '감사는 볼 수만 있습니다.');
    },
    async (app) => {
        const mina = await app.as('mina');
        ok(!(await mina.open(10)).has('승인'));
        equal((await mina.post('/requests/10/approve')).notice, '자기 신청은 결재할 수 없습니다.');
        equal((await (await app.as('jiwoo')).decide(10, 'approve')).value('상태'), '지급 대기');
        ok(!(await mina.open(10)).has('지급'));
        match((await mina.get('/payments')).row('세무 프로그램'), /하나씩: 본인 신청/u);
        const hyunsu = await app.as('hyunsu');
        const own = await hyunsu.ask('expense', { amount: '50000' });
        ok(!(await hyunsu.open(own)).has('승인'));
        ok((await mina.open(own)).has('승인'));
    },
    async (app) => {
        const { id, page } = await led(app, {
            amount: '40000',
            category: '접대비',
            memo: '한길상사 세 분과 점심 식사',
        });
        equal(page.steps, '팀장 본부장');
        equal((await (await app.as('sora')).decide(id, 'approve')).value('상태'), '지급 대기');
    },
    async (app) => {
        const nari = await app.as('nari');
        const id = await nari.draft('expense', { receipt: '', amount: '30010' });
        equal(
            (await nari.submit(id)).notice,
            '30,000원을 넘는 지출은 영수증 번호를 적어야 제출할 수 있습니다.'
        );
        equal((await nari.open(id)).value('상태'), '작성 중');
        await nari.ask('expense', { receipt: '', amount: '30000' });
    },
    async (app) => {
        const nari = await app.as('nari');
        const amount = async (form) =>
            (await nari.open(await nari.draft('trip', form))).value('신청 금액');
        equal(await amount({ startOn: '2026-11-24', endOn: '2026-11-26' }), '190,000원');
        equal(
            await amount({ startOn: '2026-11-24', endOn: '2026-11-24', place: 'abroad' }),
            '170,000원'
        );
        const { chromium } = await import('@playwright/test');
        const browser = await chromium.launch();
        try {
            const page = await browser.newPage();
            await page.goto(`${app.base}/login?next=/new/trip`);
            await page.getByRole('button', { name: /오나리/u }).click();
            await page.getByLabel('가는 곳').selectOption({ label: '해외' });
            await page.getByLabel('떠나는 날').fill('2026-12-01');
            await page.getByLabel('돌아오는 날').fill('2026-12-03');
            await page.getByLabel('교통비와 숙박비').fill('100,000');
            equal(await page.locator('output').textContent(), '3일 일비를 더해 310,000원');
        } finally {
            await browser.close();
        }
    },
    async (app) => {
        const mina = await app.as('mina');
        ok(!(await mina.open(14)).has('승인'));
        equal((await mina.decide(14, 'approve')).notice, '결재할 수 없는 신청입니다.');
        const hyunsu = await app.as('hyunsu');
        equal((await hyunsu.decide(14, 'approve')).value('상태'), '지급 대기');
        const own = await hyunsu.ask('expense', {
            amount: big,
            overReason: '연말 회계 감사 준비 비용',
        });
        ok((await mina.open(own)).has('승인'));
    },
    async (app) => {
        const haneul = await app.as('haneul');
        const page = await haneul.post('/requests/1/withdraw');
        equal(page.value('상태'), '작성 중');
        ok(!page.has('삭제'));
        equal((await haneul.post('/requests/1/remove')).notice, '지울 수 없는 신청입니다.');
        ok((await haneul.open(15)).has('삭제'));
        equal((await haneul.post('/requests/15/remove')).notice, '삭제했습니다.');
    },
    async (app) => {
        const { id, nari } = await led(app, { amount: '600000' });
        ok(!(await nari.open(id)).has('거두기'));
        match((await nari.post(`/requests/${id}/withdraw`)).notice, /거둘 수 없는 신청/u);
        ok((await (await app.as('haneul')).open(1)).has('거두기'));
    },
    async (app) => {
        const seojun = await app.as('seojun');
        match((await seojun.get('/inbox')).row('모니터 받침대'), /하나씩: 대리 결재/u);
        match(
            (await (await app.as('mina')).get('/inbox')).row('홍보물 인쇄 2차'),
            /하나씩: 합산 신청/u
        );
        const nari = await app.as('nari');
        await nari.ask('expense', { amount: '1900000', overReason: '전시 준비에 꼭 필요합니다' });
        match((await (await app.as('taeho')).get('/inbox')).row('시험 신청'), /하나씩: 예산 초과/u);
        doesNotMatch((await seojun.get('/inbox')).row('회의용 다과'), /하나씩/u);
    },
    async (app) => {
        const haneul = await app.as('haneul');
        await haneul.ask('expense', { title: '나중 신청', vendor: '가가' });
        await haneul.ask('expense', { title: '급한 신청', vendor: '나나', urgent: 'on' });
        const { text } = await (await app.as('seojun')).get('/inbox');
        const places = ['급한 신청', '회의용 다과', '모니터 받침대', '나중 신청'].map((one) =>
            text.indexOf(one)
        );
        ok(places[0] > 0);
        assert.deepEqual(
            places,
            places.toSorted((a, b) => a - b)
        );
    },
    async (app) => {
        const jiwoo = await app.as('jiwoo');
        equal((await jiwoo.decide(2, 'approve')).status, 404);
        const less = { amount: '300,000' };
        match((await jiwoo.decide(17, 'approve', less)).notice, /금액을 줄이는 이유를 5자 이상/u);
        const page = await jiwoo.decide(17, 'approve', {
            ...less,
            grantReason: '중복된 수량을 뺍니다',
        });
        equal(page.value('인정 금액'), '300,000원');
        match((await jiwoo.decide(3, 'approve', { amount: '340000' })).notice, /신청 금액까지/u);
    },
    async (app) => {
        const hyunsu = await app.as('hyunsu');
        match((await hyunsu.get('/budgets')).row('영업팀'), /6,410,000원/u);
        await (
            await app.as('jiwoo')
        ).decide(17, 'approve', { amount: '300000', grantReason: '중복된 수량을 뺍니다' });
        match((await hyunsu.get('/budgets')).row('영업팀'), /6,360,000원/u);
        match((await hyunsu.get('/payments')).row('홍보물 인쇄 2차'), /300,000원/u);
    },
    async (app) => {
        const mina = await app.as('mina');
        const page = await mina.decide(3, 'approve');
        equal(page.value('상태'), '지급 대기');
        ok(!page.has('지급'));
        match((await mina.get('/payments')).row('부산 고객사 방문'), /하나씩: 본인이 승인한 신청/u);
        equal((await (await app.as('jiwoo')).post('/requests/3/pay')).value('상태'), '지급 완료');
    },
    async (app) => {
        const mina = await app.as('mina');
        ok((await mina.open(1)).text.startsWith(hidden));
        equal((await mina.open(17)).value('상태'), '재무 검토 중');
        equal((await mina.open(11)).value('상태'), '지급 대기');
        equal((await (await app.as('hyunsu')).open(1)).value('상태'), '팀장 검토 중');
    },
    async (app) => {
        const mina = await app.as('mina');
        await mina.get('/team?status=paid&kind=&q=');
        await mina.get('/policy');
        const kept = await mina.get('/team');
        ok(kept.text.includes('야간 택시비') && !kept.text.includes('홍보물 인쇄 1차'));
        ok((await mina.get('/team?reset=1')).text.includes('홍보물 인쇄 1차'));
        await mina.get('/team?status=paid&kind=&q=');
        await mina.enter();
        ok((await mina.get('/team')).text.includes('홍보물 인쇄 1차'));
    },
    async (app) => {
        const haneul = await app.as('haneul');
        const me = await haneul.get('/me');
        equal(me.html.match(/type="checkbox"/gu).length, 2);
        match(me.text, /승인이 끝났습니다.*지급되었습니다/u);
        await haneul.post('/me', { paid: 'on' });
        await (await app.as('seojun')).decide(1, 'approve');
        const word = '승인이 끝났습니다: 회의용 다과';
        ok(!(await haneul.get('/notices')).text.includes(word));
        await haneul.post('/me', { paid: 'on', finished: 'on' });
        ok(!(await haneul.get('/notices')).text.includes(word));
        await (await app.as('mina')).post('/requests/1/pay');
        ok((await haneul.get('/notices')).text.includes('지급되었습니다: 회의용 다과'));
    },
    async (app) => {
        const nari = await app.as('nari');
        const id = await nari.draft('expense', {
            overReason: '예산을 넘는 까닭입니다',
            urgent: 'on',
        });
        equal((await nari.open(id)).value('급함'), '급한 신청');
        const page = await nari.post(`/requests/${id}/copy`);
        match(page.html, /<h1>시험 신청 \(복사\)<\/h1>/u);
        equal(page.value('상태'), '작성 중');
        for (const name of ['영수증 번호', '예산 초과 사유', '급함'])
            equal(page.value(name), undefined);
    },
    async (app) => {
        const nari = await app.as('nari');
        const line = async (kind, form) => (await nari.open(await nari.ask(kind, form))).steps;
        const first = { vendor: 'ABC 상사', amount: '290000', usedOn: '2026-11-03' };
        equal(await line('card', first), '팀장');
        equal(
            await line('expense', { vendor: 'abc상사', amount: '290000', usedOn: '2026-11-10' }),
            '팀장 재무'
        );
        equal(
            await line('expense', { vendor: 'abc상사', amount: '290000', usedOn: '2026-11-18' }),
            '팀장'
        );
        equal(
            await line('expense', { vendor: 'abc상사', amount: '290000', usedOn: '2026-10-20' }),
            '팀장'
        );
    },
    async (app) => {
        const { id, nari } = await led(app, { amount: '600000' });
        const mina = await app.as('mina');
        await mina.decide(id, 'ask', why);
        await nari.edit(id, 'expense', { amount: '600000', memo: '설명을 더했습니다' });
        const page = await nari.submit(id);
        equal(page.value('상태'), '재무 검토 중');
        match(page.line[0], /강태호 승인/u);
    },
    async (app) => {
        const { id, nari } = await led(app, { amount: '600000' });
        await (await app.as('mina')).decide(id, 'ask', why);
        await nari.edit(id, 'expense', { amount: '610000' });
        const page = await nari.submit(id);
        equal(page.value('상태'), '팀장 검토 중');
        match(page.line[0], /차례 \(강태호\)/u);
    },
    async (app) => {
        const nari = await app.as('nari');
        const id = await nari.draft('expense', { amount: '1600000' });
        equal(
            (await nari.submit(id)).notice,
            '이번 달 예산을 넘습니다. 예산 초과 사유를 10자 이상 적으세요.'
        );
        await nari.edit(id, 'expense', {
            amount: '1600000',
            overReason: '전시 준비에 꼭 필요합니다',
        });
        equal((await nari.submit(id)).notice, '제출했습니다.');
    },
    async (app) => {
        await (
            await app.as('hyunsu')
        ).post('/budgets', { team: '영업팀', month: '2026-11', amount: '6410000' });
        const nari = await app.as('nari');
        const id = await nari.ask('expense', {
            amount: '20000',
            overReason: '전시 준비에 꼭 필요합니다',
        });
        equal((await nari.open(id)).steps, '팀장 본부장 재무');
    },
    async (app) => {
        const yujin = await app.as('yujin');
        ok(!(await yujin.open(2)).has('승인'));
        equal((await yujin.decide(2, 'approve')).notice, '결재할 수 없는 신청입니다.');
        match((await yujin.get('/')).html, /결재할 것 0건/u);
        const page = await (await app.as('seojun')).decide(2, 'approve');
        match(page.log, /이서준 · 승인 \(최유진 대신\)/u);
    },
    async (app) => {
        const doyun = await app.as('doyun');
        const id = await doyun.ask('expense', { amount: '1000010' });
        match((await doyun.open(id)).line[0], /차례 \(임재원\)/u);
        const sora = await app.as('sora');
        await (
            await app.as('taeho')
        ).post('/absences', { from: '2026-11-18', to: '2026-11-19', deputy: '' });
        const nari = await app.as('nari');
        const small = await nari.ask('expense', { amount: '20000' });
        ok((await sora.open(small)).has('승인'));
    },
    async (app) => {
        const doyun = await app.as('doyun');
        const id = await doyun.ask('trip', { base: '1000000' });
        equal((await doyun.open(id)).steps, '팀장 본부장 재무');
        const page = await (await app.as('jaewon')).decide(id, 'approve');
        equal(page.value('상태'), '재무 검토 중');
        match(page.log, /승인 \(최유진 대신\).*임재원 · 이어서 승인/u);
    },
    async (app) => {
        await (
            await app.as('jaewon')
        ).post('/absences', { from: '2026-11-18', to: '2026-11-19', deputy: 'seojun' });
        match((await (await app.as('seojun')).open(9)).line[0], /차례 \(조현수\)/u);
        ok((await (await app.as('hyunsu')).open(9)).has('승인'));
        const sua = await app.as('sua');
        const id = await sua.ask('expense', {
            category: '접대비',
            memo: '협력사 세 분과 점심 식사',
        });
        equal((await (await app.as('seojun')).decide(id, 'approve')).value('상태'), '지급 대기');
    },
    async (app) => {
        const { id, nari, taeho } = await askedInOctober(app);
        const late = await nari.draft('expense', { usedOn: '2026-10-21', vendor: '다른 곳' });
        await closeOctober(app);
        equal((await nari.submit(late)).notice, '2026년 10월은 마감되어 제출할 수 없습니다.');
        equal((await nari.submit(id)).value('상태'), '팀장 검토 중');
        ok((await taeho.open(id)).has('승인'));
    },
    async (app) => {
        await (await app.as('mina')).post('/requests/5/pay');
        const hyunsu = await app.as('hyunsu');
        const page = await hyunsu.post('/requests/5/cancel-pay', why);
        equal(page.value('상태'), '지급 대기');
        match(page.line.join(','), /강태호 승인.*문소라 승인/u);
        match((await hyunsu.get('/payments')).row('거래처 저녁 식사'), /하나씩: 다시 지급/u);
        ok((await (await app.as('mina')).open(5)).has('지급'));
    },
    async (app) => {
        const nari = await app.as('nari');
        const before = await nari.ask('expense', { vendor: '가가', amount: '400000' });
        await (
            await app.as('hyunsu')
        ).post('/policy', {
            leadLimit: '300000',
            headLimit: '2000000',
            tripLimit: '1000000',
            cardLimit: '300000',
        });
        equal((await nari.open(before)).steps, '팀장');
        const after = await nari.ask('expense', { vendor: '나나', amount: '400000' });
        equal((await nari.open(after)).steps, '팀장 재무');
    },
    async (app) => {
        const seojun = await app.as('seojun');
        const version = /name="version" value="(\d+)"/u.exec((await seojun.open(1)).html)[1];
        const haneul = await app.as('haneul');
        await haneul.post('/requests/1/withdraw');
        await haneul.edit(1, 'expense', { amount: '450000' });
        await haneul.submit(1);
        const page = await seojun.post('/requests/1/approve', { version });
        equal(page.notice, '그사이 신청이 바뀌었습니다. 내용을 다시 확인하세요.');
        equal(page.value('상태'), '팀장 검토 중');
    },
    async (app) => {
        await (await app.as('mina')).decide(17, 'reject', why);
        for (const id of ['nari', 'taeho'])
            ok(
                (await (await app.as(id)).get('/notices')).text.includes(
                    '반려되었습니다: 홍보물 인쇄 2차'
                )
            );
        ok(!(await (await app.as('sora')).get('/notices')).text.includes('반려되었습니다'));
    },
    async (app) => {
        const eunbi = await app.as('eunbi');
        const seen = await eunbi.open(1);
        doesNotMatch(seen.log, /열람/u);
        equal((await eunbi.get('/audit?q=열람')).row('열람'), undefined);
        match(
            (await (await app.as('hyunsu')).get('/audit?q=열람')).row('배은비'),
            /열람 회의용 다과/u
        );
    },
];

/** 10월에 쓴 돈으로 신청을 내고 보완 요청을 받는다. */
export async function askedInOctober(app) {
    const nari = await app.as('nari');
    const taeho = await app.as('taeho');
    const id = await nari.ask('expense', { usedOn: '2026-10-20' });
    await taeho.decide(id, 'ask', why);
    return { id, nari, taeho };
}
/** 10월에 남은 지급 하나를 끝내고 마감한다. */
export async function closeOctober(app) {
    const hyunsu = await app.as('hyunsu');
    const refused = await hyunsu.post('/closing/2026-10/close');
    match(refused.notice, /지급을 기다리는 신청이 1건/u);
    await (await app.as('mina')).post('/requests/11/pay');
    equal((await hyunsu.post('/closing/2026-10/close')).notice, '2026년 10월을 마감했습니다.');
    return hyunsu;
}

export const conflicts = [
    async (app) => {
        const doyun = await app.as('doyun');
        const days = { startOn: '2026-12-01', endOn: '2026-12-02' };
        const at = async (base) =>
            (await doyun.open(await doyun.ask('trip', { ...days, base }))).line[0];
        match(await at('940000'), /차례 \(임재원\)/u);
        match(await at('939990'), /차례 \(이서준\)/u);
        match((await doyun.get('/people')).text, /1,000,000원까지 대신/u);
    },
    async (app) => {
        const seojun = await app.as('seojun');
        match((await seojun.open(1)).text, /보류하면 신청한 사람에게 알림이 갑니다/u);
        equal((await seojun.decide(1, 'hold', why)).value('상태'), '보류');
        const page = await (await app.as('haneul')).get('/notices');
        ok(!page.text.includes('회의용 다과'));
        match(page.text, /디자인 도구 구독/u);
    },
    async (app) => {
        const hyunsu = await app.as('hyunsu');
        await hyunsu.post('/requests/5/pay');
        match((await hyunsu.get('/payments')).text, /지급한 사람은 스스로 취소할 수 없습니다/u);
        equal((await hyunsu.post('/requests/5/cancel-pay', why)).value('상태'), '지급 대기');
    },
    async (app) => {
        const page = await (await app.as('hyunsu')).get('/export.csv?month=2026-11');
        match(page.html, /서버실 케이블.*반려됨/u);
        doesNotMatch(page.html, /명함 인쇄/u);
    },
    async (app) => {
        const seojun = await app.as('seojun');
        const before = await seojun.get('/budgets');
        match(before.text, /보류와 보완 요청도 그대로 잡아 둡니다/u);
        match(before.row('디자인팀'), /458,000원/u);
        await seojun.decide(1, 'ask', why);
        match((await seojun.get('/budgets')).row('디자인팀'), /410,000원/u);
    },
];
