// facts와 conflicts를 앱에서 확인한다. 순서는 oracle.mjs와 같다.
import assert from 'node:assert/strict';
import { said } from './check-app.mjs';

const { equal, match, ok, doesNotMatch } = assert;
const lee = 'lee';
const park = 'park';
const choi = 'choi';
const pick = (patient, doctor, kind, day) => ({ patient, doctor, kind, day });
const desk = { at: '/desk/book' };
const shotForm = { temperature: '36.5', allergy: 'none' };

/** 문가람의 예약 두 건을 만든다. */
async function fillGaram(garam) {
    match(await garam.book(pick('garam', lee, 'first', '2026-11-12'), '09:00'), /예약했습니다/u);
    match(await garam.book(pick('garam', choi, 'first', '2026-11-16'), '09:00'), /예약했습니다/u);
}
const again11 = pick('jun', lee, 'again', '2026-11-11');

export const facts = [
    async ({ as }) => {
        const garam = await as('garam');
        await fillGaram(garam);
        const third = pick('garam', park, 'first', '2026-11-17');
        equal(await garam.book(third, '09:00'), '예약은 두 건까지 할 수 있습니다.');
    },
    async ({ as }) => {
        const garam = await as('garam');
        const { html } = await garam.get('/');
        equal(html.match(/<option value="2026-11-\d\d"/gu).length, 14);
        ok(html.includes('2026-11-22') && !html.includes('2026-11-23'));
        equal((await garam.get('/?day=2026-11-23')).status, 400);
    },
    async ({ as }) => {
        const jun = await as('jun');
        const again = await jun.times(pick('jun', choi, 'again', '2026-11-10'));
        const first = await jun.times(pick('jun', choi, 'first', '2026-11-10'));
        ok(again.has('12:00') && !again.has('12:30') && !again.has('13:00') && again.has('13:30'));
        ok(first.has('11:30') && !first.has('12:00') && !first.has('13:00'));
    },
    async ({ as }) => {
        const jun = await as('jun');
        const on = async (day) => [...(await jun.times(pick('jun', choi, 'again', day))).keys()];
        const saturday = await on('2026-11-14');
        equal(saturday[0], '09:00');
        equal(saturday.at(-1), '12:30');
        for (const day of ['2026-11-15', '2026-11-13']) {
            equal((await on(day)).length, 0);
            match(
                (await jun.get(`/?doctor=choi&day=${day}`)).text,
                /고를 수 있는 시간이 없습니다/u
            );
        }
    },
    async ({ as }) => {
        const garam = await as('garam');
        await garam.book(pick('garam', choi, 'first', '2026-11-16'), '10:00');
        const first = await garam.times(pick('garam', choi, 'first', '2026-11-16'));
        const again = await garam.times(pick('garam', choi, 'again', '2026-11-16'));
        const full = (times) => [...times].filter(([, slot]) => slot.full).map(([time]) => time);
        assert.deepEqual(full(first), ['09:30', '10:00', '10:30']);
        assert.deepEqual(full(again), ['10:00', '10:30']);
    },
    async ({ as }) => {
        const jun = await as('jun');
        equal(await jun.book(again11, '10:00'), '자리가 나면 자동으로 예약됩니다.');
        match(await jun.line('/visits', '기다리는 순서'), /2번째/u);
    },
    async ({ as }) => {
        const today = pick('garam', choi, 'again', '2026-11-09');
        const online = [...(await (await as('garam')).times(today)).keys()];
        const byDesk = [...(await (await as('desk')).times(today, '/desk/book')).keys()];
        equal(online[0], '11:30');
        equal(byDesk[0], '11:00');
        const early = await (await as('desk')).times({ ...today, doctor: park }, '/desk/book');
        ok(!early.has('10:00') && early.has('11:00'));
    },
    async ({ as }) => {
        const sora = await as('sora');
        match(await sora.book(pick('sora', choi, 'again', '2026-11-12'), '16:00'), /90일 안에/u);
        match(await sora.book(pick('sora', lee, 'first', '2026-11-12'), '16:00'), /재진으로/u);
        equal(await sora.book(pick('sora', lee, 'again', '2026-11-12'), '16:00'), '예약했습니다.');
    },
    async ({ as }) => {
        const jun = await as('jun');
        match(await jun.book(pick('jun', lee, 'test', '2026-11-10'), '10:00'), /30일 안에/u);
        const sora = await as('sora');
        equal(await sora.book(pick('sora', choi, 'test', '2026-11-10'), '10:30'), '예약했습니다.');
    },
    async ({ as }) => {
        const times = await (await as('sora')).times(pick('sora', choi, 'test', '2026-11-10'));
        equal([...times.keys()].at(-1), '11:00');
    },
    async ({ as }) => {
        const garam = await as('garam');
        const last = async (day) =>
            [...(await garam.times(pick('garam', choi, 'shot', day))).keys()].at(-1);
        equal(await last('2026-11-10'), '17:00');
        equal(await last('2026-11-14'), '12:00');
    },
    async ({ as }) => {
        const garam = await as('garam');
        match(
            await garam.book(pick('garam', choi, 'shot', '2026-11-10'), '14:00'),
            /예약했습니다/u
        );
        match(await garam.book(pick('garam', choi, 'shot', '2026-11-20'), '14:00'), /14일 이상/u);
        const sora = await as('sora');
        match(await sora.book(pick('haneul', park, 'shot', '2026-11-11'), '14:00'), /14일 이상/u);
        match(
            await sora.book(pick('haneul', park, 'shot', '2026-11-14'), '10:00'),
            /예약했습니다/u
        );
    },
    async ({ as }) => {
        const sora = await as('sora');
        match(
            await sora.book(pick('haneul', choi, 'first', '2026-11-11'), '14:00'),
            /만 13세 미만/u
        );
        equal(
            await sora.book(pick('haneul', park, 'again', '2026-11-11'), '14:00'),
            '예약했습니다.'
        );
    },
    async ({ as }) => {
        const sora = await as('sora');
        const visit = await sora.linkTo('/visits', '11월 11일');
        for (const day of ['2026-11-12', '2026-11-16'])
            equal(await sora.move(visit, day, '15:00'), '예약을 옮겼습니다.');
        const { text } = await sora.get(visit);
        doesNotMatch(text, /예약 옮기기/u);
        match(text, /예약 취소/u);
    },
    async ({ as }) => {
        const garam = await as('garam');
        await garam.book(pick('garam', choi, 'shot', '2026-11-16'), '14:00');
        await garam.book(pick('garam', lee, 'first', '2026-11-17'), '14:00');
        const shot = await garam.linkTo('/visits', '접종');
        const first = await garam.linkTo('/visits', '초진', '이 원장');
        await garam.post(`${shot}/form`, shotForm);
        await garam.post(`${first}/form`, { since: '어제', allergy: 'none' });
        match((await garam.get(shot)).text, /문진표 냄/u);
        await garam.move(shot, '2026-11-18', '14:00');
        await garam.move(first, '2026-11-19', '14:00');
        match((await garam.get(shot)).text, /문진표 아직 안 냄/u);
        match((await garam.get(first)).text, /문진표 냄/u);
    },
    async ({ as }) => {
        // 강준이 배도윤 뒤에 기다리다가 다른 예약 두 건을 채운다.
        const jun = await as('jun');
        await jun.book(again11, '10:00');
        await jun.book(pick('jun', lee, 'again', '2026-11-12'), '09:00');
        await jun.book(pick('jun', lee, 'again', '2026-11-16'), '09:00');
        const sora = await as('sora');
        await sora.post(`${await sora.linkTo('/visits', '11월 11일')}/cancel`);
        match(await jun.line('/visits', '기다리는 순서'), /11월 11일/u);
        ok(await (await as('desk')).line('/desk?day=2026-11-11', '배도윤', '예약됨'));
    },
    async ({ as }) => {
        const bom = await as('bom');
        match(await bom.line('/family', '서단'), /0번/u);
        match(
            await bom.book(pick('dan', park, 'first', '2026-11-10'), '10:00'),
            /세 번 오지 않아/u
        );
    },
    async ({ as }) => {
        const visitor = await as('desk');
        const choice = pick('bom', choi, 'first', '2026-11-12');
        equal(await visitor.book(choice, '10:00', desk), '대신 예약했습니다.');
    },
    async ({ as }) => {
        const jun = await as('jun');
        await jun.book(again11, '10:00');
        await jun.book(pick('jun', lee, 'again', '2026-11-12'), '09:00');
        await (await as('desk')).deskAct('강준', 'miss');
        const { text } = await jun.get('/visits');
        match(text, /기다리는 예약이 없습니다/u);
        match(text, /11월 12일 \(목\) 09:00 · 강준 · 이 원장 · 재진 · 예약됨/u);
        match(text, /오지 않은 횟수: 3번/u);
    },
    async ({ as }) => {
        const visitor = await as('desk');
        await visitor.post('/blocked/bom');
        const bom = await as('bom');
        match((await bom.get('/visits')).text, /오지 않은 횟수: 0번/u);
        match(await bom.book(pick('bom', choi, 'first', '2026-11-12'), '10:00'), /예약했습니다/u);
    },
    async ({ as }) => {
        const visitor = await as('desk');
        match(await visitor.line('/desk', '강준'), /오지 않음/u);
        doesNotMatch(await visitor.line('/desk', '남기훈'), /오지 않음/u);
        doesNotMatch(await visitor.line('/desk', '한결'), /오지 않음/u);
    },
    async ({ as }) => {
        const visitor = await as('desk');
        await visitor.deskAct('강준', 'miss');
        match((await visitor.get('/people/jun')).text, /오지 않은 횟수 3번/u);
        equal(await visitor.deskAct('강준', 'arrive'), '바꿨습니다.');
        match((await visitor.get('/people/jun')).text, /오지 않은 횟수 2번/u);
    },
    async ({ as }) => {
        const visitor = await as('desk');
        await visitor.deskAct('임하나', 'arrive');
        match(await visitor.line('/desk', '배도윤'), /1번째/u);
        match(await visitor.line('/desk', '남기훈'), /2번째/u);
        match(await visitor.line('/desk', '임하나'), /3번째/u);
        // 남기훈은 더 늦은 예약이다. 배도윤이 나중에 도착해도 앞에 선다.
        await visitor.deskAct('배도윤', 'undo');
        await visitor.deskAct('배도윤', 'arrive');
        match(await visitor.line('/desk', '배도윤'), /1번째/u);
    },
    async ({ as }) => {
        const doctor = await as('lee');
        await doctor.post('/doctor/call', {}, '/doctor');
        match(said(await doctor.post('/doctor/call', {}, '/doctor')), /먼저 끝내세요/u);
        match(said(await doctor.post('/doctor/finish', { finding: '' }, '/doctor')), /소견/u);
        equal(
            said(await doctor.post('/doctor/finish', { finding: '감기' }, '/doctor')),
            '진료를 끝냈습니다.'
        );
    },
    async ({ as }) => {
        const sora = await as('sora');
        const { text } = await sora.get(await sora.linkTo('/visits', '10월 19일'));
        match(text, /커피를 줄이고/u);
        doesNotMatch(text, /위염/u);
    },
    async ({ as }) => {
        const visitor = await as('desk');
        match(await visitor.deskAct('정이든', 'arrive'), /열이 있어/u);
        const visit = await visitor.linkTo('/desk', '오아람');
        const at = `/visits/${visit.split('/').at(-1)}/form`;
        equal(
            said(await visitor.post(at, { ...shotForm, temperature: '38' })),
            '문진표를 냈습니다.'
        );
        await visitor.post(at, { ...shotForm, temperature: '37.4' });
        equal(await visitor.deskAct('오아람', 'arrive'), '바꿨습니다.');
    },
    async ({ as }) => {
        const visitor = await as('desk');
        match(await visitor.line('/desk', '강준'), /확인 필요/u);
        match(await visitor.line('/desk', '정이든'), /확인 필요/u);
        doesNotMatch(await visitor.line('/desk', '오아람'), /확인 필요/u);
    },
    async ({ as }) => {
        const garam = await as('garam');
        await garam.book(pick('garam', choi, 'first', '2026-11-10'), '16:30');
        await garam.book(pick('garam', lee, 'first', '2026-11-12'), '17:00');
        doesNotMatch((await garam.get(await garam.linkTo('/visits', '16:30'))).text, /가산/u);
        match((await garam.get(await garam.linkTo('/visits', '17:00'))).text, /30% 가산/u);
        const jun = await as('jun');
        await jun.book(pick('jun', choi, 'shot', '2026-11-14'), '10:00');
        match((await jun.get(await jun.linkTo('/visits', '접종'))).text, /진료비 32,000원\n/u);
    },
    async ({ as }) => {
        const sora = await as('sora');
        await sora.book(pick('haneul', park, 'again', '2026-11-11'), '14:00');
        await sora.book(pick('haneul', park, 'again', '2026-11-16'), '14:00');
        const fee = async (day) =>
            (await sora.get(await sora.linkTo('/visits', day, '윤하늘'))).text;
        match(await fee('11월 11일'), /진료비 5,900원 \(나이 50% 할인\)/u);
        match(await fee('11월 16일'), /진료비 11,800원\n/u);
    },
    async ({ as }) => {
        const visitor = await as('desk');
        match((await visitor.get(await visitor.linkTo('/desk', '오아람'))).text, /진료비 0원/u);
    },
    async ({ as }) => {
        const sora = await as('sora');
        await sora.book(pick('sora', choi, 'first', '2026-11-12'), '09:00');
        for (const day of ['2026-11-16', '2026-11-17'])
            match(
                await sora.book(
                    pick('okja', day.endsWith('6') ? lee : choi, 'first', day),
                    '09:00'
                ),
                /예약했습니다/u
            );
        match(await sora.book(pick('okja', park, 'first', '2026-11-18'), '09:00'), /두 건까지/u);
    },
    async ({ as }) => {
        const sora = await as('sora');
        await sora.book(pick('okja', choi, 'first', '2026-11-12'), '09:00');
        match(said(await sora.post('/family/okja/remove', {}, '/family')), /지울 수 없습니다/u);
        match(said(await sora.post('/family/haneul/remove', {}, '/family')), /목록에서 뺐습니다/u);
    },
    async ({ as }) => {
        const sora = await as('sora');
        await sora.book(pick('haneul', park, 'again', '2026-11-16'), '14:00');
        await sora.book(pick('okja', park, 'first', '2026-11-16'), '10:00');
        const garam = await as('garam');
        await garam.book(pick('garam', park, 'first', '2026-11-16'), '14:00');
        match((await garam.get('/visits')).text, /기다리는 순서 1번째/u);
        const manager = await as('manager');
        const dayOff = { target: park, date: '2026-11-16', part: 'afternoon', reason: '학회' };
        match(said(await manager.post('/days-off', dayOff)), /취소한 예약: 1건/u);
        ok(await sora.line('/visits', '윤하늘', '취소됨 (박 원장 휴진)'));
        ok(await sora.line('/visits', '윤옥자', '예약됨'));
        ok(await sora.line('/notices', '윤하늘', '휴진'));
        match((await garam.get('/visits')).text, /기다리는 예약이 없습니다/u);
        ok(await garam.line('/notices', '기다리던 예약을 지웠습니다'));
    },
    async ({ as }) => {
        const manager = await as('manager');
        const dayOff = { target: lee, date: '2026-11-11', part: 'all', reason: '학회' };
        await manager.post('/days-off', dayOff);
        const sora = await as('sora');
        const choice = pick('sora', lee, 'again', '2026-11-11');
        equal((await sora.times(choice)).size, 0);
        const { html } = await manager.get('/days-off');
        const remove = /11월 11일.*?action="([^"]+remove)"/u.exec(html)[1];
        await manager.post(remove, {}, '/days-off');
        equal((await sora.times(choice)).get('10:00').full, false);
        ok(await sora.line('/visits', '11월 11일', '취소됨'));
    },
    async ({ as }) => {
        const visitor = await as('desk');
        match((await visitor.get('/closing')).text, /다음에 마감할 날: 11월 7일/u);
        equal(said(await visitor.post('/closing')), '마감했습니다.');
        match(said(await visitor.post('/closing')), /진료 시간이 끝난 뒤/u);
    },
    async ({ as }) => {
        const visitor = await as('desk');
        await visitor.post('/closing');
        doesNotMatch((await visitor.get('/closing')).text, /마감 취소/u);
        match(said(await visitor.post('/closing/reopen', {}, '/closing')), /볼 수 없는/u);
        const manager = await as('manager');
        equal((await manager.get('/closing')).html.match(/마감 취소<\/button>/gu).length, 1);
        match(
            said(await manager.post('/closing/reopen', {}, '/closing')),
            /2026-11-07 마감을 취소/u
        );
        match(await visitor.line('/desk?day=2026-11-07', '문가람'), /오지 않음/u);
    },
    async ({ as }) => {
        const manager = await as('manager');
        const row = () => manager.line('/stats', '이 원장');
        match(await row(), /1건 0건 0건/u);
        await (await as('desk')).post('/closing');
        match(await row(), /2건 0건 1건/u);
    },
    async ({ as }) => {
        const visitor = await as('desk');
        equal((await visitor.get('/closing/2026-11-07.csv')).status, 404);
        await visitor.post('/closing');
        const { html } = await visitor.get('/closing/2026-11-07.csv');
        match(html, /010-\*\*\*\*-1357/u);
        doesNotMatch(html, /임하나/u);
    },
    async ({ as }) => {
        const visitor = await as('desk');
        const visit = await visitor.linkTo('/desk', '강준');
        match(
            said(await visitor.post(`${visit}/cancel`, { reason: ' ' }, visit)),
            /이유를 적으세요/u
        );
        await visitor.post(`${visit}/cancel`, { reason: '열이 내려서' }, visit);
        const jun = await as('jun');
        ok(await jun.line('/notices', '열이 내려서'));
        ok(await jun.line('/visits', '취소됨 (열이 내려서)'));
    },
    async ({ as, origin, page }) => {
        const garam = await as('garam');
        await garam.book(pick('garam', lee, 'first', '2026-11-12'), '09:00');
        await page.goto(`${origin}/login`);
        await page.getByRole('button', { name: '문가람' }).click();
        await page.getByRole('link', { name: '내 예약' }).click();
        await page.getByRole('link', { name: /11월 12일/u }).click();
        await page.getByRole('link', { name: '문진표 쓰기' }).click();
        equal(await page.getByLabel('어떤 알레르기인가요').isVisible(), false);
        await page.getByLabel('언제부터 아팠나요').fill('이틀 전');
        await page.getByLabel('있음').check();
        await page.getByLabel('어떤 알레르기인가요').fill('땅콩');
        await page.getByRole('link', { name: '진료비 안내' }).click();
        await page.goBack();
        equal(await page.getByLabel('언제부터 아팠나요').inputValue(), '이틀 전');
        equal(await page.getByLabel('어떤 알레르기인가요').inputValue(), '땅콩');
        await page.getByRole('button', { name: '내기' }).click();
        await page.getByText('문진표를 냈습니다.').waitFor();
    },
];

/** 불일치는 코드의 지금 동작을 확인한다. */
export const conflicts = [
    async ({ as }) => {
        const garam = await as('garam');
        await garam.book(pick('garam', lee, 'first', '2026-11-10'), '09:30');
        await garam.book(pick('garam', choi, 'first', '2026-11-10'), '14:00');
        const early = await garam.linkTo('/visits', '09:30');
        doesNotMatch((await garam.get(early)).text, /예약 취소|예약 옮기기/u);
        match(said(await garam.post(`${early}/cancel`)), /때가 지났습니다/u);
        match((await garam.get(await garam.linkTo('/visits', '14:00'))).text, /예약 취소/u);
    },
    async ({ as }) => {
        const jun = await as('jun');
        await jun.book(again11, '10:00');
        const sora = await as('sora');
        await sora.post(`${await sora.linkTo('/visits', '11월 11일')}/cancel`);
        ok(await jun.line('/visits', '11월 11일', '예약됨'));
        equal(await (await as('desk')).line('/desk?day=2026-11-11', '배도윤'), undefined);
    },
    async ({ as }) => {
        const visitor = await as('desk');
        const { text } = await visitor.get('/people/gyeol');
        match(text, /2026-02-10, 2026-08-21, 2026-10-12/u);
        match(text, /제한됨/u);
        const gyeol = await as('gyeol');
        match(await gyeol.book(pick('gyeol', choi, 'first', '2026-11-12'), '10:00'), /세 번 오지/u);
    },
    async ({ as }) => {
        const jun = await as('jun');
        match((await jun.get('/fees')).text, /만 65세부터/u);
        match((await jun.get(await jun.linkTo('/visits', '11월 9일'))).text, /진료비 16,500원\n/u);
        const sora = await as('sora');
        await sora.book(pick('okja', choi, 'first', '2026-11-12'), '10:00');
        match((await sora.get(await sora.linkTo('/visits', '윤옥자'))).text, /나이 30% 할인/u);
    },
    async ({ as }) => {
        const garam = await as('garam');
        match((await garam.get(await garam.linkTo('/visits', '11월 7일'))).text, /21,500원/u);
    },
    async ({ as }) => {
        const manager = await as('manager');
        match(await manager.line('/stats?month=2026-10', '이 원장'), /5건 2건 2건 22%/u);
    },
    async ({ as }) => {
        const visitor = await as('desk');
        await visitor.post('/closing');
        const { text } = await (await as('garam')).get('/visits');
        match(text, /11월 7일.*오지 않음/u);
        match(text, /오지 않은 횟수: 0번/u);
    },
    async ({ as }) => {
        const sora = await as('sora');
        await sora.move(await sora.linkTo('/visits', '11월 11일'), '2026-11-12', '15:00');
        equal(await (await as('desk')).line('/desk?day=2026-11-11', '배도윤'), undefined);
        equal(
            (await sora.times(pick('sora', lee, 'again', '2026-11-11'))).get('10:00').full,
            false
        );
    },
    async ({ as }) => {
        const garam = await as('garam');
        await fillGaram(garam);
        const visitor = await as('desk');
        const third = pick('garam', park, 'first', '2026-11-17');
        equal(await visitor.book(third, '09:00', desk), '대신 예약했습니다.');
    },
    async ({ as }) => {
        const visitor = await as('desk');
        match(await visitor.line('/desk', '한결'), /초진 아직 안 냄/u);
        equal(await visitor.deskAct('한결', 'arrive'), '바꿨습니다.');
    },
];
