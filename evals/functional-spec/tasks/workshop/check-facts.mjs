// 정답표의 facts, conflicts와 같은 차례로 원래 앱을 확인한다.
import assert from 'node:assert/strict';
import {
    book,
    borrow,
    closeDay,
    DANBI,
    desk,
    excludes,
    fillBoard,
    GITAE,
    giveBack,
    handRepair,
    has,
    includes,
    JIHUN,
    join,
    MIRAE,
    notice,
    order,
    path,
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

const spans = (page) =>
    page.locator('[name=days]').evaluateAll((all) => all.map((one) => one.value).join());
const calls = (page) => page.locator('#menu a[href="/my"]').innerText();
const price = (page) => page.locator('#board-price').innerText();
const off = (page, name) => page.getByRole('button', { name, exact: true }).isDisabled();

async function fourAtOnce({ as }, who) {
    const page = await as(who);
    for (const id of [1, 3, 6, 9]) await borrow(page, id);
    await page.goto('/tools/5');
    await press(page, '점검 완료');
    await includes(page, '한 번에 4개까지 빌릴 수 있습니다.');
}
export const facts = [
    async ({ as }) => {
        const page = await as(MIRAE, '/tools/3');
        assert.equal(await spans(page), '1,3,7');
        assert.ok(await off(page, '빌리기'));
        await page.getByLabel('1일', { exact: true }).check();
        assert.ok(await off(page, '빌리기'));
        await page.getByLabel('보증 안내를 읽었습니다').check();
        assert.ok(!(await off(page, '빌리기')));
        await page.goto('/tools/1');
        assert.equal(await spans(page), '1,3');
    },
    [
        async ({ as }) => {
            const page = await as(MIRAE);
            await borrow(page, 3);
            await page.goto('/tools/6');
            await includes(page, '한 번에 2개까지 빌릴 수 있습니다.');
        },
        (driver) => fourAtOnce(driver, SERA),
        (driver) => fourAtOnce(driver, GITAE),
    ],
    async ({ as }) => {
        const page = await as(DANBI);
        assert.equal(await seats(page, 20, 'wood', 'afternoon'), '남은 자리 3곳');
        assert.equal(await seats(page, 20, 'metal', 'afternoon'), '남은 자리 3곳');
        assert.equal(await seats(page, 20, 'clay', 'afternoon'), '남은 자리 2곳');
    },
    async ({ as }) => {
        await excludes(await as(SERA, '/staff/stock'), '폐기 처리');
        const page = await as(GITAE, '/staff/stock');
        assert.ok(await off(row(page, '소나무'), '폐기 처리'));
        assert.ok(!(await off(row(page, '호두나무'), '폐기 처리')));
    },
    async ({ as }) => {
        const page = await as(DANBI, '/repairs/new');
        await includes(page, '1 / 3 단계');
        await page.getByLabel('물건 이름').fill('드릴');
        assert.ok(await off(page, '다음'));
        await page.getByLabel('전동 공구').check();
        await press(page, '다음');
        await includes(page, '2 / 3 단계');
        assert.ok(await off(page, '다음'));
        await page.getByLabel('전원').selectOption('켜진다');
        await press(page, '다음');
        await includes(page, '3 / 3 단계');
        assert.ok(await off(page, '접수하기'));
        await page.getByLabel('고장 난 곳').fill('소리가 큽니다');
        await press(page, '접수하기');
        await page.waitForURL('**/repairs');
        await includes(page, '접수했습니다.', '드릴');
    },
    async ({ as }) => {
        const staff = await as(SERA, '/staff/stock');
        await staff.getByRole('button', { name: '호두나무 판재 더하기' }).click();
        await soon(() => row(staff, '호두나무').locator('output').innerText(), '1');
        const page = await as(DANBI, '/quote');
        assert.equal(await fillBoard(page, { width: 10 }), '견적 600원');
        assert.equal(await fillBoard(page, { width: 10, count: 3 }), '견적 1,800원');
        assert.equal(await fillBoard(page, { width: 10, thickness: 18 }), '견적 600원');
        assert.equal(await fillBoard(page, { wood: '참나무', width: 10 }), '견적 1,400원');
        assert.equal(
            await fillBoard(page, { wood: '참나무', width: 10, thickness: 30 }),
            '견적 2,100원'
        );
        assert.equal(await fillBoard(page, { wood: '자작나무', width: 15 }), '견적 1,600원');
        assert.equal(await fillBoard(page, { wood: '호두나무', width: 10 }), '견적 2,200원');
    },
    async ({ as }) => {
        const page = await as(DANBI);
        await borrow(page, 3);
        await giveBack(page, '끌 세트');
        await includes(page, '카운터에서 받으면 끝납니다');
        await page.goto('/tools/6');
        await includes(page, '한 번에 2개까지 빌릴 수 있습니다.');
        await receive(await as(SERA), '끌 세트');
        await page.reload();
        assert.ok(await has(page, '빌리기'));
    },
    async ({ as }) => {
        const page = await as(DANBI);
        const names = ['counter', 'repairs', 'stock', 'stock/history', 'notices', 'days'];
        for (const name of names) {
            await page.goto(`/staff/${name}`);
            assert.equal(path(page), '/');
            await includes(page, '운영진만 여는 화면입니다.');
        }
        const staff = await as(SERA, '/staff/days');
        assert.equal(path(staff), '/');
        assert.equal(await staff.getByRole('link', { name: '쉬는 날' }).count(), 0);
        assert.equal(path(await as(GITAE, '/staff/days')), '/staff/days');
    },
    async ({ as }) => {
        const page = await as(DANBI, '/quote');
        const edge = page.getByLabel('모서리 가공');
        await fillBoard(page, { wood: '참나무', thickness: 18 });
        assert.ok(await edge.isDisabled());
        await fillBoard(page, { wood: '자작나무', thickness: 30 });
        assert.ok(await edge.isDisabled());
        for (const other of [
            { wood: '소나무', thickness: 30 },
            { wood: '참나무', thickness: 12 },
        ]) {
            await fillBoard(page, { wood: '참나무', thickness: 30 });
            assert.equal(await edge.isChecked(), false);
            await edge.check();
            await fillBoard(page, other);
            assert.equal(await edge.isChecked(), false);
        }
    },
    async ({ as }) => {
        const page = await as(DANBI);
        const helper = page.getByLabel('용접 도우미 부르기');
        await seats(page, 20, 'metal', 'morning');
        assert.ok(await helper.isEnabled());
        for (const place of [
            [16, 'metal', 'morning'],
            [20, 'metal', 'afternoon'],
            [20, 'wood', 'morning'],
        ]) {
            await seats(page, ...place);
            assert.equal(await helper.isVisible(), false);
        }
        await seats(page, 19, 'metal', 'morning');
        assert.ok((await helper.isVisible()) && (await helper.isDisabled()));
    },
    async ({ as }) => {
        const page = await as(DANBI, '/benches');
        assert.ok(await page.locator('option[value="2026-05-18"]').isDisabled());
        assert.equal(await seats(page, 17, 'wood', 'evening'), '닫는 시간입니다');
        assert.ok(await off(page, '예약'));
        assert.equal(await seats(page, 15, 'wood', 'morning'), '지난 시간입니다');
        assert.ok(await off(page, '예약'));
        assert.equal(await seats(page, 15, 'metal', 'afternoon'), '남은 자리 3곳');
    },
    async ({ as, window }) => {
        const board = await window();
        await board.clock.install();
        await board.goto('/board');
        await includes(board, '오늘 작업대');
        const page = await as(DANBI);
        assert.equal(await page.locator('a[href="/board"]').count(), 0);
        await book(page, 15, 'metal', 'evening');
        await board.clock.runFor(19_000);
        await excludes(board, '김단비)');
        await board.clock.runFor(1500);
        await soon(async () => (await text(board)).includes('(김단비)'), true);
    },
    async ({ as }) => {
        const page = await as(DANBI, '/tools', { viewport: { width: 600, height: 800 } });
        const link = page.getByRole('link', { name: '강습' });
        assert.equal(await link.isVisible(), false);
        await excludes(page, '돌려줄 날');
        await press(page, '메뉴');
        assert.ok(await link.isVisible());
        await page.setViewportSize({ width: 601, height: 800 });
        assert.equal(await has(page, '메뉴'), false);
        await includes(page, '돌려줄 날');
    },
    async ({ as }) => {
        const page = await as(DANBI, '/tools');
        await page.getByLabel('종류').selectOption('손 공구');
        await page.waitForURL('**/tools?kind=hand');
        await page.getByRole('link', { name: '강습' }).click();
        await page.getByRole('link', { name: '공구', exact: true }).click();
        await page.waitForURL('**/tools?kind=hand');
        await excludes(page, '전동 드릴');
        await page.getByRole('link', { name: '거르기 지우기' }).click();
        await includes(page, '전동 드릴');
        assert.equal(path(page), '/tools');
    },
    async ({ as }) => {
        const page = await as(DANBI, '/benches');
        await page.getByLabel('날짜').selectOption('2026-05-20');
        await page
            .getByRole('combobox', { name: '작업대', exact: true })
            .selectOption('도자 작업대');
        await page.getByLabel('시간대').selectOption('오후');
        await page.reload();
        await includes(page, '남은 자리 2곳');
        assert.equal(await page.getByLabel('시간대').inputValue(), 'afternoon');
    },
    async ({ as, enter }) => {
        const page = await as(DANBI, '/quote');
        for (const width of [10, 20, 30, 40]) {
            await fillBoard(page, { width });
            await page.locator('#keep-board').click();
        }
        await press(page, '나가기');
        await enter(page, MIRAE, '/quote');
        const kept = await page.locator('#kept li').allInnerTexts();
        assert.deepEqual(
            kept.map((one) => /\d+cm/u.exec(one)[0]),
            ['40cm', '30cm', '20cm']
        );
    },
    async ({ as }) => {
        const page = await as(DANBI);
        await startRepair(page, '식탁', '가구');
        await page.getByLabel('가장 긴 쪽(cm)').fill('150');
        await page.getByLabel('가지러 와 주세요').check();
        await page.getByLabel('주소').fill('은행나무길 3');
        await page.goto('/repairs/new');
        assert.ok(await has(page, '버리기'));
        await press(page, '이어 쓰기');
        await includes(page, '2 / 3 단계');
        assert.equal(await page.getByLabel('가장 긴 쪽(cm)').inputValue(), '150');
        assert.equal(await page.getByLabel('주소').inputValue(), '');
        await page.reload();
        await press(page, '버리기');
        assert.equal(await page.getByLabel('물건 이름').inputValue(), '');
        await page.reload();
        assert.equal(await has(page, '이어 쓰기'), false);
    },
    async ({ as }) => {
        const page = await as(DANBI);
        await startRepair(page, '식탁', '가구');
        await page.getByLabel('가장 긴 쪽(cm)').fill('100');
        assert.equal(await page.getByLabel('가지러 와 주세요').isVisible(), false);
        await page.getByLabel('가장 긴 쪽(cm)').fill('101');
        await page.getByLabel('가지러 와 주세요').check();
        assert.ok(await off(page, '다음'));
        await page.getByLabel('주소').fill('은행나무길 3');
        assert.ok(!(await off(page, '다음')));
    },
    async ({ as }) => {
        const page = await as(DANBI);
        const urgent = page.getByLabel('급합니다');
        await startRepair(page, '톱', '손 공구');
        await press(page, '다음');
        assert.ok(await urgent.isVisible());
        await press(page, '이전');
        await press(page, '이전');
        await page.getByLabel('전동 공구').check();
        await press(page, '다음');
        await page.getByLabel('전원').selectOption('켜진다');
        await press(page, '다음');
        assert.ok(await urgent.isVisible());
        await press(page, '이전');
        await press(page, '이전');
        await page.getByLabel('가구').check();
        await press(page, '다음');
        await page.getByLabel('가장 긴 쪽(cm)').fill('50');
        await press(page, '다음');
        assert.equal(await urgent.isVisible(), false);
    },
    async ({ as }) => {
        const page = await as(DANBI);
        await startRepair(page, '의자', '가구');
        await page.getByLabel('가장 긴 쪽(cm)').fill('50');
        await press(page, '이전');
        await page.getByLabel('손 공구').check();
        await page.getByLabel('가구').check();
        await press(page, '다음');
        assert.equal(await page.getByLabel('가장 긴 쪽(cm)').inputValue(), '');
    },
    async ({ as }) => {
        const page = await as(DANBI, '/settings');
        const asked = [];
        page.on('dialog', async (dialog) => {
            asked.push(dialog.type());
            await dialog.accept();
        });
        await page.getByLabel('강습 소식도 받기').check();
        await page.getByLabel('강습 소식도 받기').uncheck();
        await page.getByRole('link', { name: '강습', exact: true }).click();
        await page.waitForURL('**/classes');
        assert.deepEqual(asked, []);
        await page.goto('/settings');
        await page.getByLabel('강습 소식도 받기').check();
        await page.getByRole('link', { name: '강습', exact: true }).click();
        await page.waitForURL('**/classes');
        assert.deepEqual(asked, ['beforeunload']);
    },
    async ({ as, enter }) => {
        const page = await as(DANBI, '/settings');
        const size = () => page.evaluate(() => getComputedStyle(document.documentElement).fontSize);
        const before = await size();
        await page.getByLabel('큰 글씨').check();
        const after = await size();
        assert.notEqual(after, before);
        await press(page, '나가기');
        await enter(page, MIRAE, '/tools');
        assert.equal(await size(), after);
    },
    async ({ as }) => {
        const page = await as(DANBI);
        await excludes(page, '자리가 남은 강습');
        await page.goto('/settings');
        assert.ok(await off(page, '소식 견본 보기'));
        await page.getByLabel('강습 소식도 받기').check();
        await press(page, '소식 견본 보기');
        await press(page, '닫기');
        await press(page, '저장');
        await page.goto('/');
        await includes(page, '자리가 남은 강습', '목공 기초');
        await excludes(page, '물레 첫걸음');
    },
    async ({ as }) => {
        const page = await as(DANBI);
        await press(page, '닫기');
        await page.reload();
        await excludes(page, '집진기를 새로 들였습니다');
        const staff = await as(SERA);
        await notice(staff, '문 여는 시간이 바뀝니다');
        await page.reload();
        await includes(page, '문 여는 시간이 바뀝니다');
        assert.ok(await has(page, '닫기'));
        await notice(staff, '정전 안내', true);
        await page.reload();
        await includes(page, '정전 안내');
        assert.equal(await has(page, '닫기'), false);
    },
    [
        async ({ as }) => {
            const page = await as(MIRAE, '/laser');
            assert.equal(path(page), '/');
            assert.equal(await page.getByRole('link', { name: '레이저 절단' }).count(), 0);
            await page.goto('/quote');
            await excludes(page, '글자 새기기');
        },
        {
            flags: 'laser',
            work: async ({ as }) => {
                const page = await as(MIRAE);
                await page.getByRole('link', { name: '레이저 절단' }).click();
                await page.waitForURL('**/laser');
                await includes(page, '레이저 절단');
                await page.goto('/quote');
                await includes(page, '글자 새기기');
            },
        },
    ],
    async ({ as }) => {
        const late = await as(JIHUN, '/tools/1');
        await includes(late, '늦은 공구를 먼저 돌려주세요.');
        await giveBack(late, '클램프 세트');
        await receive(await as(SERA), '클램프 세트');
        await late.goto('/tools/1');
        await includes(late, '까지 새로 빌릴 수 없습니다.');
        const page = await as(DANBI, '/tools/1');
        await includes(page, '안전 교육을 마쳐야');
        await borrow(page, 3);
        await page.goto('/tools/1');
        await includes(page, '한 번에 2개까지');
        await excludes(page, '안전 교육을 마쳐야');
    },
    async ({ as }) => {
        const page = await as(JIHUN);
        await includes(page, '‘클램프 세트’ 반납이 2일 늦었습니다.');
        await giveBack(page, '클램프 세트');
        await receive(await as(SERA), '클램프 세트');
        await page.goto('/tools/3');
        await includes(page, '5월 17일(일)까지 새로 빌릴 수 없습니다.');
    },
    async ({ as }) => {
        const staff = await as(SERA);
        await giveBack(await as(DANBI), '끌 세트');
        await giveBack(await as(MIRAE), '직소');
        await receive(staff, '끌 세트');
        await receive(staff, '직소');
        await staff.goto('/tools/8');
        assert.equal(await state(staff), '빌릴 수 있음');
        await staff.goto('/tools/2');
        assert.equal(await state(staff), '점검 중');
        await press(staff, '점검 완료');
        assert.equal(await state(staff), '빌릴 수 있음');
    },
    async ({ as }) => {
        const second = await as(DANBI, '/tools/4');
        await press(second, '기다리기');
        await giveBack(await as(JIHUN), '클램프 세트');
        const first = await as(MIRAE);
        assert.equal(await calls(first), '내 공방');
        await receive(await as(SERA), '클램프 세트');
        await second.reload();
        assert.equal(await state(second), '맡아 둠');
        assert.equal(await has(second, '빌리기'), false);
        await first.goto('/tools/4');
        assert.ok(await has(first, '빌리기'));
        assert.equal(await calls(first), '내 공방 (1)');
        await first.goto('/my');
        await press(first, '양보하기');
        assert.equal(await calls(first), '내 공방');
        await second.reload();
        assert.equal(await calls(second), '내 공방 (1)');
        assert.ok(await has(second, '빌리기'));
    },
    async ({ as }) => {
        const staff = await as(SERA);
        await giveBack(await as(DANBI), '끌 세트');
        await receive(staff, '끌 세트', true);
        await staff.goto('/tools/8');
        assert.equal(await state(staff), '점검 중');
        assert.equal(await has(staff, '점검 완료'), false);
        await desk(staff, '끌 세트', '맡기');
        assert.equal(await row(staff, '끌 세트', '공방 공구').count(), 1);
        await desk(staff, '끌 세트', '다 고침');
        await staff.goto('/tools/8');
        assert.equal(await state(staff), '빌릴 수 있음');
    },
    async ({ as }) => {
        const page = await as(DANBI, '/tools/1');
        await includes(page, '안전 교육을 마쳐야');
        const staff = await as(SERA, '/classes/1');
        await press(staff, '출석');
        await page.reload();
        assert.ok(await has(page, '빌리기'));
        await press(staff, '출석 지우기');
        await page.goto('/my');
        await includes(page, '안전 교육: 마침');
    },
    async ({ as }) => {
        const page = await as(MIRAE);
        assert.equal(await seats(page, 21, 'metal', 'evening'), '남은 자리 3곳');
        await join(page, 4);
        assert.equal(await seats(page, 21, 'metal', 'evening'), '남은 자리 1곳');
        await page.goto('/my');
        await press(row(page, '금속 심화'), '신청 거두기');
        assert.equal(await seats(page, 21, 'metal', 'evening'), '남은 자리 3곳');
    },
    async ({ as }) => {
        const page = await as(DANBI);
        assert.equal(await seats(page, 20, 'wood', 'morning'), '남은 자리 3곳');
        await press(page, '예약');
        await soon(() => page.locator('#seats').innerText(), '남은 자리 2곳');
        await join(page, 2);
        await includes(page, '신청했습니다.', '3자리 남음');
        await page.reload();
        await includes(page, '2자리 남음');
    },
    async ({ as }) => {
        const page = await as(DANBI);
        const staff = await as(SERA);
        const board = { wood: '참나무', thickness: 30, count: 2 };
        assert.equal(await stockCount(staff, '참나무'), 14);
        for (const [edge, left] of [
            [false, 14],
            [true, 12],
        ]) {
            await order(page, board, edge);
            assert.equal(await stockCount(staff, '참나무'), 12);
            await page.goto('/my');
            await press(page, '재료 거두기');
            assert.equal(await stockCount(staff, '참나무'), left);
        }
    },
    async ({ as }) => {
        const owner = await as(GITAE);
        const mirae = await as(MIRAE, '/my');
        await includes(mirae, '5월 19일(화) 오전 금속 작업대');
        await closeDay(owner, '2026-05-19');
        await mirae.reload();
        await includes(mirae, '쉬는 날이 되어 5월 19일(화) 오전 금속 작업대 예약을 거두었습니다.');
        const jihun = await as(JIHUN, '/my');
        assert.ok((await row(jihun, '조각도').innerText()).includes('5월 20일(수)'));
        await press(owner, '다시 열기');
        await jihun.reload();
        assert.ok((await row(jihun, '조각도').innerText()).includes('5월 20일(수)'));
        await mirae.reload();
        assert.equal(await row(mirae, '5월 19일(화)').count(), 0);
    },
    async ({ as }) => {
        const danbi = await as(DANBI, '/my');
        await press(row(danbi, '끌 세트'), '하루 더 쓰기');
        assert.equal(await has(danbi, '하루 더 쓰기'), false);
        const jihun = await as(JIHUN, '/my');
        assert.equal(await has(row(jihun, '클램프'), '하루 더 쓰기'), false);
        assert.ok(await has(row(jihun, '조각도'), '하루 더 쓰기'));
        await danbi.goto('/tools/10');
        await press(danbi, '기다리기');
        await jihun.reload();
        assert.equal(await has(row(jihun, '조각도'), '하루 더 쓰기'), false);
    },
    async ({ as }) => {
        const jihun = await as(JIHUN, '/repairs');
        await includes(jihun, '앞에 1건');
        const mirae = await as(MIRAE);
        await handRepair(mirae, '줄톱');
        assert.ok((await row(mirae, '줄톱').innerText()).includes('앞에 2건'));
        await handRepair(mirae, '급한 톱', true);
        assert.ok((await row(mirae, '급한 톱').innerText()).includes('앞에 0건'));
        await jihun.reload();
        await includes(jihun, '앞에 2건');
    },
    async ({ as }) => {
        const staff = await as(SERA);
        const danbi = await as(DANBI);
        await desk(staff, '전기 인두', '맡기');
        await desk(staff, '전기 인두', '부품값 적기', 20_000);
        await danbi.goto('/repairs');
        await includes(danbi, '고치는 중', '28,000원');
        await desk(staff, '전기 인두', '부품값 적기', 20_001);
        await danbi.reload();
        await includes(danbi, '부품값을 여쭙니다');
        await press(danbi, '그만두기');
        assert.ok((await row(danbi, '전기 인두').innerText()).includes('3,000원'));
        const owner = await as(GITAE);
        await desk(owner, '접이식 톱', '맡기');
        await desk(owner, '접이식 톱', '부품값 적기', 100);
        await includes(await as(JIHUN, '/repairs'), '부품값을 여쭙니다');
    },
    async ({ as }) => {
        const mirae = await as(MIRAE, '/my');
        assert.equal(await has(row(mirae, '목공 기초'), '신청 거두기'), false);
        assert.equal(await has(row(mirae, '5월 15일(금) 저녁'), '예약 거두기'), false);
        assert.ok(await has(row(await as(JIHUN, '/my'), '물레 첫걸음'), '신청 거두기'));
        const danbi = await as(DANBI);
        await book(danbi, 16, 'wood', 'morning');
        await danbi.goto('/my');
        assert.ok(await has(row(danbi, '5월 16일(토) 오전'), '예약 거두기'));
    },
    async ({ as }) => {
        const page = await as(DANBI);
        assert.equal(
            await book(page, 15, 'wood', 'afternoon'),
            '그 시간에 신청한 강습이 있습니다.'
        );
        await book(page, 16, 'clay', 'afternoon');
        assert.equal(await join(page, 2), '그 시간에 작업대를 예약했습니다.');
    },
];
export const conflicts = [
    async ({ as }) => {
        const page = await as(DANBI, '/help');
        await includes(page, '한 번에 10장부터 10% 싸게');
        await page.goto('/quote');
        assert.equal(await fillBoard(page, { width: 10, count: 10 }), '견적 6,000원');
        await page.getByLabel('장수').fill('11');
        assert.equal(await price(page), '견적 5,900원');
    },
    async ({ as, window }) => {
        const page = await as(JIHUN, '/settings');
        await includes(page, '문 앞 화면 어디에서나 이름 대신 ‘회원’으로');
        assert.equal(await page.getByLabel('문 앞 화면에 이름 보이기').isChecked(), false);
        await book(page, 15, 'clay', 'evening');
        const board = await window({ viewport: { width: 1200, height: 900 } });
        await board.goto('/board');
        await includes(board, '(회원)');
        assert.ok((await row(board, '클램프 세트').innerText()).includes('오지훈'));
    },
    async ({ as }) => {
        const page = await as(DANBI, '/my');
        await press(row(page, '끌 세트'), '하루 더 쓰기');
        await includes(page, '5월 18일(월)까지 쓰세요.');
    },
    async ({ as }) => {
        const page = await as(JIHUN);
        await excludes(await as(JIHUN, '/my'), '5월 12일');
        for (const date of [19, 20])
            assert.match(await book(page, date, 'wood', 'morning'), /예약했습니다/u);
        assert.equal(
            await book(page, 21, 'wood', 'morning'),
            '앞으로 쓸 예약은 3건까지 할 수 있습니다.'
        );
    },
    async ({ as }) => {
        const page = await as(SERA, '/staff/stock?low=1');
        await excludes(page, '사포 묶음');
        const link = await page
            .getByRole('link', { name: '지금 보이는 목록 내려받기' })
            .getAttribute('href');
        const file = await (await page.request.get(link)).text();
        assert.ok(file.includes('사포 묶음') && file.includes('목공 본드'));
        const sorted = await (await page.request.get('/staff/stock.csv?sort=count')).text();
        assert.ok(sorted.split('\r\n')[1].includes('호두나무'));
    },
];
