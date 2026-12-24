// 정답표의 mutants와 같은 차례다. 같은 조작(look)의 결과가 원래 앱은 right, 버그를 심은 앱은 wrong이어야 한다.
import {
    book,
    borrow,
    closeDay,
    DANBI,
    desk,
    fillBoard,
    GITAE,
    giveBack,
    has,
    JIHUN,
    MIRAE,
    notice,
    order,
    press,
    receive,
    row,
    seats,
    SERA,
    soon,
    startRepair,
    state,
    stockCount,
    text,
} from './check-kit.mjs';

const seen = (yes) => (yes ? '보임' : '안 보임');
const said = (page) => page.locator('.said').innerText();

export const mutants = [
    {
        look: async ({ as }) => {
            const page = await as(MIRAE);
            await borrow(page, 3);
            await page.goto('/tools/6');
            return seen(await has(page, '빌리기'));
        },
        right: '안 보임',
        wrong: '보임',
    },
    {
        look: async ({ as }) => {
            await giveBack(await as(MIRAE), '직소');
            const staff = await as(SERA);
            await receive(staff, '직소');
            await staff.goto('/tools/2');
            return state(staff);
        },
        right: '점검 중',
        wrong: '빌릴 수 있음',
    },
    {
        look: async ({ as }) => {
            await press(await as(DANBI, '/tools/2'), '기다리기');
            return seen(await has(await as(MIRAE, '/my'), '하루 더 쓰기'));
        },
        right: '안 보임',
        wrong: '보임',
    },
    {
        look: async ({ as }) => {
            await giveBack(await as(JIHUN), '클램프 세트');
            await receive(await as(SERA), '클램프 세트');
            return seen((await text(await as(MIRAE, '/tools?free=1'))).includes('클램프 세트'));
        },
        right: '보임',
        wrong: '안 보임',
    },
    {
        look: async ({ as }) => {
            await closeDay(await as(GITAE), '2026-05-19');
            return row(await as(JIHUN, '/my'), '조각도')
                .locator('td')
                .nth(1)
                .innerText();
        },
        right: '5월 20일(수)',
        wrong: '5월 19일(화)',
    },
    {
        look: async ({ as }) => {
            const page = await as(JIHUN);
            await giveBack(page, '클램프 세트');
            await receive(await as(SERA), '클램프 세트');
            await page.goto('/tools/3');
            return page.locator('.warn').innerText();
        },
        right: '늦게 돌려주어 5월 17일(일)까지 새로 빌릴 수 없습니다.',
        wrong: '늦게 돌려주어 5월 16일(토)까지 새로 빌릴 수 없습니다.',
    },
    {
        look: async ({ as }) =>
            seen(await has(row(await as(MIRAE, '/my'), '목공 기초'), '신청 거두기')),
        right: '안 보임',
        wrong: '보임',
    },
    {
        look: async ({ as }) => {
            const page = await as(DANBI);
            await seats(page, 16, 'metal', 'morning');
            return seen(await page.getByLabel('용접 도우미 부르기').isVisible());
        },
        right: '안 보임',
        wrong: '보임',
    },
    {
        look: async ({ as }) => seats(await as(DANBI), 17, 'wood', 'evening'),
        right: '닫는 시간입니다',
        wrong: '남은 자리 3곳',
    },
    {
        look: async ({ as }) => seats(await as(DANBI), 21, 'metal', 'evening'),
        right: '남은 자리 3곳',
        wrong: '남은 자리 1곳',
    },
    {
        look: async ({ as }) => {
            const page = await as(DANBI);
            await order(page, { wood: '참나무', thickness: 30, count: 2 }, true);
            await page.goto('/my');
            await press(page, '재료 거두기');
            return String(await stockCount(await as(SERA), '참나무'));
        },
        right: '12',
        wrong: '14',
    },
    {
        look: async ({ as }) => {
            await order(await as(DANBI), { wood: '참나무', count: 2 });
            const staff = await as(SERA, '/staff/stock');
            return seen((await row(staff, '참나무').innerText()).includes('모자람'));
        },
        right: '보임',
        wrong: '안 보임',
    },
    {
        look: async ({ as }) => {
            const staff = await as(SERA);
            await desk(staff, '전기 인두', '맡기');
            await desk(staff, '전기 인두', '부품값 적기', 20_000);
            return seen(await has(await as(DANBI, '/repairs'), '바꿔 주세요'));
        },
        right: '안 보임',
        wrong: '보임',
    },
    {
        look: async ({ as }) => {
            const staff = await as(SERA);
            await desk(staff, '전기 인두', '맡기');
            await desk(staff, '전기 인두', '부품값 적기', 50_000);
            await desk(staff, '접이식 톱', '맡기');
            return said(staff);
        },
        right: '한 번에 2건까지 맡습니다.',
        wrong: '맡았습니다.',
    },
    {
        look: async ({ as }) => {
            const page = await as(DANBI);
            await startRepair(page, '책상', '가구');
            await page.getByLabel('가장 긴 쪽(cm)').fill('100');
            return seen(await page.getByLabel('가지러 와 주세요').isVisible());
        },
        right: '안 보임',
        wrong: '보임',
    },
    {
        look: async ({ as }) => {
            const page = await as(DANBI, '/quote');
            await fillBoard(page, { wood: '참나무', thickness: 30 });
            await page.getByLabel('모서리 가공').check();
            return fillBoard(page, { wood: '소나무', thickness: 12 });
        },
        right: '견적 600원',
        wrong: '견적 3,600원',
    },
    {
        look: async ({ as }) =>
            fillBoard(await as(DANBI, '/quote'), { wood: '자작나무', width: 15 }),
        right: '견적 1,600원',
        wrong: '견적 1,700원',
    },
    {
        look: async ({ as }) => {
            const page = await as(DANBI);
            await startRepair(page, '책상', '가구');
            await page.getByLabel('가장 긴 쪽(cm)').fill('150');
            await page.getByLabel('가지러 와 주세요').check();
            await page.getByLabel('주소').fill('은행나무길 3');
            await page.goto('/repairs/new');
            await press(page, '이어 쓰기');
            return `주소 ‘${await page.getByLabel('주소').inputValue()}’`;
        },
        right: '주소 ‘’',
        wrong: '주소 ‘은행나무길 3’',
    },
    {
        look: async ({ as }) => {
            const page = await as(DANBI);
            await press(page, '닫기');
            await notice(await as(SERA), '문 여는 시간이 바뀝니다');
            await page.reload();
            return seen((await text(page)).includes('문 여는 시간이 바뀝니다'));
        },
        right: '보임',
        wrong: '안 보임',
    },
    {
        look: async ({ as }) => {
            const page = await as(DANBI);
            await book(page, 20, 'wood', 'morning');
            return page.locator('#seats').innerText();
        },
        right: '남은 자리 2곳',
        wrong: '남은 자리 3곳',
    },
];
