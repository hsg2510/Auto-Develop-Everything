// 심은 버그마다 같은 조작을 하고 화면에서 보이는 것을 준다. [조작, 원래 앱의 결과, 버그가 있는 앱의 결과]
import { said } from './check-app.mjs';

const pick = (patient, doctor, kind, day) => ({ patient, doctor, kind, day });
const booked = '예약했습니다.';
const bookedWithForm = '예약했습니다. 문진표도 내 주세요.';
const lastTime =
    (doctor, kind) =>
    async ({ as }) =>
        [...(await (await as('sora')).times(pick('sora', doctor, kind, '2026-11-10'))).keys()].at(
            -1
        );
async function cancelSora(as) {
    const sora = await as('sora');
    await sora.post(`${await sora.linkTo('/visits', '11월 11일')}/cancel`);
}
async function dayOff(as, target, date, part) {
    await (await as('manager')).post('/days-off', { target, date, part, reason: '학회' });
}
const feeAt = async (visitor, ...words) => {
    const { text } = await visitor.get(await visitor.linkTo('/visits', ...words));
    return /진료비 (\d.*)/u.exec(text)[1];
};

export const mutants = [
    [
        async ({ as }) => {
            const garam = await as('garam');
            await garam.book(pick('garam', 'lee', 'first', '2026-11-12'), '09:00');
            await garam.book(pick('garam', 'choi', 'first', '2026-11-16'), '09:00');
            return garam.book(pick('garam', 'park', 'first', '2026-11-17'), '09:00');
        },
        '예약은 두 건까지 할 수 있습니다.',
        bookedWithForm,
    ],
    [lastTime('choi', 'shot'), '17:00', '17:30'],
    [lastTime('choi', 'test'), '11:00', '11:30'],
    [
        async ({ as }) =>
            (await as('sora')).book(pick('sora', 'choi', 'again', '2026-11-12'), '09:00'),
        '90일 안에 이 의사에게 진료받은 적이 없습니다. 초진으로 예약하세요.',
        booked,
    ],
    [
        async ({ as }) => {
            const garam = await as('garam');
            await garam.book(pick('garam', 'choi', 'shot', '2026-11-10'), '14:00');
            return garam.book(pick('garam', 'choi', 'shot', '2026-11-20'), '14:00');
        },
        '접종은 14일 이상 띄워야 합니다.',
        bookedWithForm,
    ],
    [
        async ({ as }) =>
            (await as('bom')).book(pick('dan', 'park', 'first', '2026-11-10'), '10:00'),
        '세 번 오지 않아 온라인으로 예약할 수 없습니다. 02-555-0119로 전화하세요.',
        bookedWithForm,
    ],
    [
        async ({ as }) => {
            const garam = await as('garam');
            await garam.book(pick('garam', 'choi', 'shot', '2026-11-16'), '14:00');
            const visit = await garam.linkTo('/visits', '접종');
            await garam.post(`${visit}/form`, { temperature: '36.5', allergy: 'none' });
            await garam.move(visit, '2026-11-18', '14:00');
            return /문진표 (냄|아직 안 냄)/u.exec((await garam.get(visit)).text)[1];
        },
        '아직 안 냄',
        '냄',
    ],
    [
        async ({ as }) => {
            const sora = await as('sora');
            const visit = await sora.linkTo('/visits', '11월 11일');
            for (const day of ['2026-11-12', '2026-11-16']) await sora.move(visit, day, '15:00');
            return (await sora.get(visit)).text.includes('예약 옮기기');
        },
        false,
        true,
    ],
    [
        async ({ as }) => (await as('desk')).deskAct('정이든', 'arrive'),
        '열이 있어 오늘은 접종할 수 없습니다. 예약을 취소하고 다시 잡아 주세요.',
        '바꿨습니다.',
    ],
    [
        async ({ as }) => {
            const desk = await as('desk');
            await desk.deskAct('강준', 'miss');
            await desk.deskAct('강준', 'arrive');
            return /오지 않은 횟수 (\d번)/u.exec((await desk.get('/people/jun')).text)[1];
        },
        '2번',
        '3번',
    ],
    [
        async ({ as }) => {
            const jun = await as('jun');
            await jun.book(pick('jun', 'lee', 'again', '2026-11-11'), '10:00');
            await (await as('desk')).deskAct('강준', 'miss');
            return (await jun.get('/visits')).text.includes('기다리는 예약이 없습니다');
        },
        true,
        false,
    ],
    [
        async ({ as }) => {
            const jun = await as('jun');
            await jun.book(pick('jun', 'lee', 'again', '2026-11-11'), '10:00');
            for (const day of ['2026-11-12', '2026-11-16'])
                await jun.book(pick('jun', 'lee', 'again', day), '09:00');
            await cancelSora(as);
            return (await jun.get('/visits')).text.match(/ · 예약됨/gu).length;
        },
        // 오늘 10:00의 지난 예약까지 센 수다.
        3,
        4,
    ],
    [
        async ({ as }) => {
            const desk = await as('desk');
            await desk.deskAct('임하나', 'arrive');
            return /\d번째/u.exec(await desk.line('/desk', '임하나'))[0];
        },
        '3번째',
        '1번째',
    ],
    [
        async ({ as }) => {
            const sora = await as('sora');
            await sora.book(pick('haneul', 'park', 'again', '2026-11-16'), '14:00');
            await dayOff(as, 'park', '2026-11-16', 'all');
            return (await sora.get('/notices')).text.includes('윤하늘');
        },
        true,
        false,
    ],
    [
        async ({ as }) => {
            const sora = await as('sora');
            await sora.book(pick('sora', 'choi', 'first', '2026-11-12'), '17:00');
            return (await feeAt(sora, '17:00')).includes('30% 가산');
        },
        true,
        false,
    ],
    [
        async ({ as }) => {
            const sora = await as('sora');
            await sora.book(pick('haneul', 'park', 'again', '2026-11-16'), '14:00');
            return feeAt(sora, '윤하늘', '11월 16일');
        },
        '11,800원',
        '5,900원 (나이 50% 할인)',
    ],
    [
        async ({ as }) => {
            const garam = await as('garam');
            await garam.book(pick('garam', 'choi', 'first', '2026-11-16'), '09:00');
            await dayOff(as, 'choi', '2026-11-16', 'afternoon');
            return (await garam.line('/visits', '11월 16일')).split(' · ').at(-1);
        },
        '예약됨',
        '취소됨 (최 원장 휴진)',
    ],
    [
        async ({ as }) => /\d건/u.exec(await (await as('manager')).line('/stats', '이 원장'))[0],
        '1건',
        '3건',
    ],
    [
        async ({ as }) => {
            const { html } = await (await as('desk')).get('/closing/2026-11-05.csv');
            return /010-[^"]+/u.exec(html)[0];
        },
        '010-****-9080',
        '010-6671-9080',
    ],
    [
        async ({ as }) => {
            const sora = await as('sora');
            await sora.book(pick('okja', 'choi', 'first', '2026-11-12'), '09:00');
            return said(await sora.post('/family/okja/remove', {}, '/family'));
        },
        '잡아 둔 예약이 있어 지울 수 없습니다. 예약을 먼저 취소하세요.',
        '목록에서 뺐습니다.',
    ],
];
