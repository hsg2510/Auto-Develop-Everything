import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { QaCheck, QaStep } from '@ade/contracts';
import type { QaBrowserPort } from '@ade/ports';
import { QaBrowserRuntime } from './index.js';
import { Site } from './testing/site.js';
import {
    click,
    done,
    fill,
    nobody,
    outlineOf,
    signalsOf,
    target,
    unique,
    visit,
} from './testing/visits.js';

const site = new Site();
const runtime = new QaBrowserRuntime({ accounts: { read: nobody } });
let pages = 0;
/** Opens a page with this content. */
function show(body: string): Promise<QaBrowserPort> {
    const path = '/page-' + String(++pages);
    site.page(path, body);
    return visit(runtime, site, path, { entry: path });
}
function failed(reason: string) {
    return { status: 'failed', reason };
}
function text(wanted: string, present = true): QaCheck {
    return { kind: 'text', text: wanted, present };
}
function control(
    state: Extract<QaCheck, { kind: 'control' }>['state'],
    ...wanted: Parameters<typeof target>
): QaCheck {
    return { kind: 'control', target: target(...wanted), state };
}
function value(expected: string, ...wanted: Parameters<typeof target>): QaCheck {
    return { kind: 'value', target: target(...wanted), value: expected };
}
async function expectChecks(browser: QaBrowserPort, held: boolean, checks: readonly QaCheck[]) {
    const results = await Promise.all(checks.map((check) => browser.holds(check)));
    expect(checks.filter((_check, index) => results[index] !== held)).toEqual([]);
}
/** Writes the name of a pressed button into the page. */
const note = `<output id="note"></output><script>addEventListener('click', ({ target }) => {
const button = target.closest('button'); if (button) note.textContent += '[' + (button.dataset.note ?? button.textContent.trim()) + ']'; });</script>`;

beforeAll(() => site.start());
afterAll(async () => {
    await runtime.close();
    await site.stop();
});

function row(name: string): string {
    return `<tr><td>${name}</td><td><button data-note="${name}">삭제</button></td></tr>`;
}
/** Without any role, and with a text of its own next to the button. */
function card(name: string): string {
    return `<div><h3>${name}</h3><div><button data-note="${name}">담기</button><span>0개</span></div></div>`;
}
function twice(name: string): QaStep {
    return { kind: 'double-click', target: target('button', name) };
}
function select(name: string, option: string): QaStep {
    return { kind: 'select', target: target('combobox', name), option };
}

describe.concurrent('targets', () => {
    it('uses the names that the outline shows', async () => {
        const long = '아주 긴 이름 '.repeat(100).trim();
        const browser = await show(
            `<button data-note="odd">  저장\n&nbsp; 하기\u200B </button><button data-note="quoted" aria-label='say "hi" it&apos;s: ok'></button>
            <button data-note="long">${long}</button><button data-note="none"></button>
            <button data-note="huge">${'긴 '.repeat(500)}</button><p role="status">저장됨</p>${note}`
        );
        const { outline } = await browser.read();
        const names = [...outline.matchAll(/^- '?button "(.*)"'?$/gmu)].map((match) => match[1]);
        expect(names).toHaveLength(3);
        expect(names).toContain(long);
        for (const name of names)
            expect(await browser.act(click('button', name ?? ''))).toEqual(done);
        expect(await browser.act(click('button', 'say "hi" it\'s: ok'))).toEqual(done);
        expect(await browser.act(click('button', ''))).toEqual(done);
        expect(await browser.holds(text('[odd][quoted][long][quoted][none]'))).toBe(true);
        await expectChecks(browser, true, [
            control('visible', 'status', '저장됨'),
            control('visible', 'text', '저장됨'),
        ]);
        await expectChecks(browser, false, [control('hidden', 'status', '저장됨')]);
    });

    it('tells controls with the same name apart by what surrounds them', async () => {
        const browser = await show(
            `<table>${row('할 일 1')}${row('할 일 10')}${row('빵')}</table>
            <section>${card('우유')}${card('치즈')}</section>
            <div role="group" aria-label="위"><button data-note="up">이동</button></div>
            <div role="group" aria-label="아래"><button data-note="down">이동</button></div>
            <ul><li><input value="연필"><button data-note="연필">삭제</button></li></ul>${note}`
        );
        const steps = [
            click('button', '삭제', '할 일 1'),
            click('button', '삭제', '할 일 10 삭제'),
            click('button', '담기', '치즈'),
            click('button', '이동', '아래'),
            click('button', '삭제', '연필'),
        ];
        for (const step of steps) expect(await browser.act(step)).toEqual(done);
        expect(await browser.holds(text('[할 일 1][할 일 10][치즈][down][연필]'))).toBe(true);
        const failures = await Promise.all([
            browser.act(click('button', '삭제')),
            browser.act(click('button', '삭제', '할 일')),
            browser.act(click('button', '삭제', '없는 일')),
            browser.act(click('link', '삭제', '빵')),
        ]);
        expect(failures).toEqual(
            ['ambiguous', 'ambiguous', 'missing', 'missing'].map((why) => failed('target-' + why))
        );
    });

    it('never guesses an entry whose text only stands nearby', async () => {
        const browser = await show(
            `<main><section><p>우유를 지웠습니다</p><div><h3>빵</h3><button>삭제</button></div></section></main>${note}`
        );
        expect(await browser.act(click('button', '삭제', '우유'))).toEqual(
            failed('target-missing')
        );
        expect(await browser.act(click('button', '삭제', '빵'))).toEqual(done);
    });

    it('prefers the control in an open modal dialog', async () => {
        const browser = await show(
            `<button data-note="behind" onclick="document.querySelector('dialog').showModal()">삭제</button>
            <dialog><p>정말 지울까요?</p><button data-note="front" onclick="this.closest('dialog').close()">삭제</button></dialog>${note}`
        );
        for (let i = 0; i < 2; i++)
            expect(await browser.act(click('button', '삭제'))).toEqual(done);
        expect(await browser.holds(text('[behind][front]'))).toBe(true);
    });

    it('explains why a control cannot be used', async () => {
        const browser = await show(
            `<button disabled title="Not yet" onmouseenter="">Locked</button><button aria-disabled="true">Off</button><input aria-label="Fixed" readonly value="1">
            <div style="position:relative;width:200px"><button>Under</button><div style="position:absolute;inset:0;background:#fff"></div></div>
            <button hidden>Hidden</button><button id="late" disabled>Late</button><script>setTimeout(() => { late.disabled = false; }, 1500);</script>`
        );
        expect(await browser.act(click('button', 'Late'))).toEqual(done);
        const reasons = await Promise.all(
            [
                click('button', 'Locked'),
                click('button', 'Off'),
                fill('Fixed', '2'),
                click('button', 'Under'),
                click('button', 'Hidden'),
                fill('Off', '1', 'button'),
            ].map((step) => browser.act(step))
        );
        expect(reasons).toEqual(
            ['disabled', 'disabled', 'disabled', 'covered', 'missing', 'disabled'].map((why) =>
                failed('target-' + why)
            )
        );
        const hover: QaStep = { kind: 'hover', target: target('button', 'Locked') };
        expect(await browser.act(hover)).toEqual(done);
    });

    it('waits for something in front of a control to go away', async () => {
        const browser = await show(
            `<button>Go</button><div id="cover" style="position:fixed;inset:0"></div>${note}
            <script>setTimeout(() => { cover.remove(); }, 1200);</script>`
        );
        expect(await browser.act(click('button', 'Go'))).toEqual(done);
        expect(await browser.holds(text('[Go]'))).toBe(true);
    });

    it('switches boxes that are only drawn', async () => {
        const hidden = 'opacity:0;width:0;height:0;position:absolute';
        const box = 'display:inline-block;width:30px;height:20px;background:#888';
        const browser = await show(
            `<label style="position:relative">Drawn<input type="checkbox" style="opacity:0;position:absolute;left:0"><span style="${box};position:absolute;left:0"></span></label><br>
            <label aria-label="Slider"><input type="checkbox" role="switch" aria-label="Slider" style="${hidden}"><span style="${box}"></span></label><br>
            <label><input type="checkbox">Plain</label>`
        );
        for (const [role, name] of [
            ['checkbox', 'Drawn'],
            ['switch', 'Slider'],
            ['checkbox', 'Plain'],
        ] as const) {
            expect(await browser.holds(control('unchecked', role, name))).toBe(true);
            expect(await browser.act(click(role, name))).toEqual(done);
            await expectChecks(browser, true, [control('checked', role, name)]);
        }
        expect(await browser.act(click('switch', 'Plain'))).toEqual(failed('target-missing'));
    });
});

describe.concurrent('steps', () => {
    it('sends two requests for two quick clicks', async () => {
        site.answer('/orders', (_request, response) => response.end());
        const browser = await show(
            `<button onclick="fetch('/orders', { method: 'POST' })">주문</button><button disabled>품절</button>`
        );
        expect(await browser.act(twice('주문'))).toEqual(done);
        expect(site.count('POST /orders')).toBe(2);
        expect(await browser.act(twice('품절'))).toEqual(failed('target-disabled'));
    });

    it('fills in every kind of field and accepts what the field makes of it', async () => {
        const browser = await show(
            `<input aria-label="Short" maxlength="3"><textarea aria-label="Note"></textarea><div contenteditable role="textbox" aria-label="Rich"></div>
            <input type="date" aria-label="Day"><input type="number" aria-label="Amount"><input type="search" aria-label="Find" onkeyup="keys.textContent = 'Keys ' + this.value">
            <p id="keys"></p><button>Go</button>`
        );
        const steps = [
            fill('Short', 'abcdef'),
            fill('Note', 'one\ntwo'),
            fill('Rich', '굵은 글'),
            fill('Day', '2026-12-24'),
            fill('Amount', '12', 'spinbutton'),
            fill('Find', '우유', 'searchbox'),
        ];
        for (const step of steps) expect(await browser.act(step)).toEqual(done);
        await expectChecks(browser, true, [
            value('abc', 'textbox', 'Short'),
            value('one two', 'textbox', 'Note'),
            value('굵은 글', 'textbox', 'Rich'),
            value('2026-12-24', 'textbox', 'Day'),
            value('12', 'spinbutton', 'Amount'),
            text('Keys 우유'),
        ]);
        expect(await browser.act(fill('Day', '24.12.2026'))).toEqual(done);
        expect(await browser.act(fill('Amount', 'many', 'spinbutton'))).toEqual(done);
        expect(await browser.holds(value('', 'spinbutton', 'Amount'))).toBe(true);
        expect(await browser.act(fill('Go', 'x', 'button'))).toEqual(failed('failed'));
        expect(await browser.act(fill('Find', 'x'))).toEqual(failed('target-missing'));
    });

    it('chooses from built-in lists and from drawn ones', async () => {
        const browser = await show(
            `<select aria-label="색"><option value="r">빨강</option><option value="b"> 파랑 </option><option disabled>검정</option></select>
            <button role="combobox" aria-expanded="false" onclick="list.hidden = false">크기</button>
            <ul id="list" role="listbox" hidden onclick="chosen.textContent = 'Size ' + event.target.textContent; this.hidden = true"><li role="option">큰</li><li role="option">작은</li></ul><p id="chosen"></p>`
        );
        expect(await browser.act(select('색', '파랑'))).toEqual(done);
        await expectChecks(browser, true, [
            value('파랑', 'combobox', '색'),
            value('b', 'combobox', '색'),
            text('파랑', false),
        ]);
        expect(await browser.act(select('크기', '작은'))).toEqual(done);
        expect(await browser.holds(text('Size 작은'))).toBe(true);
        for (const step of [select('색', '초록'), select('색', '검정'), select('크기', '중간')])
            expect(await browser.act(step)).toEqual(failed('option-missing'));
    });

    it('presses keys where the last step has left off and changes the screen', async () => {
        const browser = await show(
            `<form onsubmit="event.preventDefault(); out.textContent = 'Sent'"><input aria-label="Name"></form><p id="out"></p>
            <style>#wide{display:none}@media(min-width:800px){#wide{display:block}}</style><p id="wide">Wide</p>`
        );
        await browser.act(fill('Name', 'x'));
        expect(await browser.act({ kind: 'press', key: 'Enter' })).toEqual(done);
        await expectChecks(browser, true, [text('Sent'), text('Wide')]);
        expect(await browser.act({ kind: 'resize', screen: 'phone' })).toEqual(done);
        await expectChecks(browser, true, [text('Wide', false)]);
        await browser.act({ kind: 'resize', screen: 'desktop' });
        await expectChecks(browser, true, [text('Wide')]);
    });

    it('accepts dialogs and reports what they said', async () => {
        const browser = await show(
            `<button onclick="if (confirm('우유를 지울까요?')) { item.remove(); alert('지웠습니다'); }">삭제</button><p id="item">우유</p>
            <button onclick="this.textContent = prompt('이름', '기본')">이름</button><button>그대로</button>
            <script>addEventListener('beforeunload', (event) => { event.preventDefault(); });</script>`
        );
        await browser.act(click('button', '삭제'));
        await expectChecks(browser, true, [
            text('지웠습니다'),
            text('우유를 지울까요?'),
            // The answered question still names it, but it has gone.
            text('우유', false),
            { kind: 'count', text: '우유', count: 0 },
        ]);
        await expectChecks(browser, false, [text('지웠습니다', false)]);
        expect(await outlineOf(browser)).toMatch(
            /^- alert "우유를 지울까요\?"\n- alert "지웠습니다"\n/u
        );
        await browser.act(click('button', '이름'));
        expect(await outlineOf(browser)).toMatch(/^- alert "이름"\n- button "삭제"\n/u);
        await browser.act(click('button', '그대로'));
        expect(await outlineOf(browser)).not.toContain('alert');
        expect(await browser.act({ kind: 'reload' })).toEqual(done);
        expect(await browser.holds(text('우유'))).toBe(true);
    });

    it('lets a page copy text, as a browser with a window does', async () => {
        const browser = await show(
            `<button onclick="navigator.clipboard.writeText('x').then(() => { this.textContent = '복사됨'; })">복사</button>`
        );
        await browser.act(click('button', '복사'));
        expect(await browser.holds(control('visible', 'button', '복사됨'))).toBe(true);
        expect(await signalsOf(browser)).toEqual([]);
    });
});

describe.concurrent('checks', () => {
    it('waits for what comes late and for what goes late', async () => {
        const browser = await show(
            `<p id="old">Loading</p><script>setTimeout(() => { old.remove(); document.body.append('Ready'); }, 1800);</script>`
        );
        await expectChecks(browser, true, [
            text('Ready'),
            text('Loading', false),
            control('hidden', 'text', 'Loading'),
        ]);
    });

    it('does not believe an absence that lasts only a moment', async () => {
        const browser = await show(
            `<p id="item">Item</p><script>setInterval(() => { item.hidden = true; setTimeout(() => { item.hidden = false; }, 60); }, 600);</script>`
        );
        await expectChecks(browser, false, [text('Item', false)]);
    });

    it('reads what a person sees', async () => {
        const browser = await show(
            `<style>.up{text-transform:uppercase}.new::before{content:"신규 "}</style>
            <p>남은 <b>3</b>개</p><span style="display:inline-block">사과</span><span style="display:inline-block">배</span>
            <button class="up">save</button><p class="new">상품</p><p hidden>숨김</p><p style="visibility:hidden">투명</p>
            <p style="opacity:0">사라짐</p><div style="height:0;overflow:hidden">접힘</div><details><summary>더 보기</summary>자세히</details>
            <input value="입력값"><textarea>긴 글</textarea><select><option>선택지</option></select><input type="submit" value="보내기">
            <p>반복 반복</p><p>반복</p><script>const never = '스크립트';</script>`
        );
        await expectChecks(browser, true, [
            ...['남은 3개', '사과 배', '사과배', 'SAVE', 'save', '신규 상품'].map((it) => text(it)),
            ...['더 보기', '보내기'].map((it) => text(it)),
            ...['숨김', '투명', '사라짐', '접힘', '자세히'].map((it) => text(it, false)),
            ...['입력값', '긴 글', '선택지', '스크립트'].map((it) => text(it, false)),
            { kind: 'count', text: '반복', count: 3 },
            { kind: 'count', text: '반복 반복', count: 1 },
            { kind: 'count', text: '없음', count: 0 },
        ]);
        await expectChecks(browser, false, [
            text('없음'),
            text('숨김'),
            text('남은 3개', false),
            { kind: 'count', text: '반복', count: 2 },
        ]);
    });

    it('judges the state of exactly one control', async () => {
        const browser = await show(
            `<button>Twice</button><button>Twice</button><button disabled>Off</button><button>On</button>
            <button aria-pressed="true">Bold</button><div role="tab" aria-selected="false">Second</div><button hidden>Away</button>
            <ul><li>우유 <input type="checkbox" checked aria-label="완료"></li><li>빵 <input type="checkbox" aria-label="완료"></li></ul>`
        );
        await expectChecks(browser, true, [
            control('disabled', 'button', 'Off'),
            control('enabled', 'button', 'On'),
            control('checked', 'button', 'Bold'),
            control('unchecked', 'tab', 'Second'),
            control('hidden', 'button', 'Away'),
            control('checked', 'checkbox', '완료', '우유'),
            control('unchecked', 'checkbox', '완료', '빵'),
        ]);
        await expectChecks(browser, false, [
            control('visible', 'button', 'Twice'),
            control('hidden', 'button', 'Twice'),
            control('enabled', 'button', 'Off'),
            control('checked', 'button', 'On'),
            control('visible', 'button', 'Away'),
        ]);
    });

    const plan = target('form', '계획');
    const same: QaCheck = { kind: 'same', target: plan };
    const remember: QaStep = { kind: 'remember', target: plan };
    const form = `<form aria-label="계획" onsubmit="return false"><ul><li>우유 ${unique}</li><li>빵</li></ul>
        <input aria-label="메모" value="아침"><input type="password" aria-label="암호" value="hidden-word">
        <select aria-label="순위"><option>높음</option><option>낮음</option></select>
        <input type="checkbox" aria-label="완료"><button id="save">저장</button></form><p id="clock">1</p>
        <button onclick="document.querySelector('ul').append(document.querySelector('li'))">순서</button>
        <button onclick="save.disabled=true; clock.textContent='2'">밖</button>`;

    it('QA-RUN-14 tells what a part of the page shows, but no password', async () => {
        const browser = await show(form);
        const content = '우유 {{unique}} 빵 저장\n[아침]\n[높음]\n[ ]';
        expect(await browser.act(remember)).toEqual({ status: 'done', content });
        const long = await show(`<ul aria-label="긴 목록">${'<li>항목</li>'.repeat(500)}</ul>`);
        const seen = await long.act({ kind: 'remember', target: target('list', '긴 목록') });
        expect(seen).toMatchObject({ content: expect.stringMatching(/^.{1000}…$/su) as string });
        expect(await long.holds({ kind: 'same', target: target('list', '긴 목록') })).toBe(true);
        expect(await browser.act({ kind: 'remember', target: target('list', '없음') })).toEqual(
            failed('target-missing')
        );
    });

    it('QA-RUN-14 notices another order, value or choice and nothing else', async () => {
        const changes: readonly QaStep[] = [
            click('button', '순서'),
            fill('메모', '저녁'),
            select('순위', '낮음'),
            click('checkbox', '완료'),
        ];
        await Promise.all(
            changes.map(async (change) => {
                const browser = await show(form);
                expect(await browser.holds(same)).toBe(false);
                await browser.act(remember);
                expect(await browser.act(click('button', '밖'))).toEqual(done);
                expect(await browser.holds(same)).toBe(true);
                expect(await browser.act(change)).toEqual(done);
                expect(await browser.holds(same)).toBe(false);
                expect(await browser.act({ kind: 'reload' })).toEqual(done);
                expect(await browser.holds(same)).toBe(true);
            })
        );
    });
});

it('cuts a long outline at the end of a line', async () => {
    const browser = await show(`<ul>${'<li>하나의 긴 목록 항목</li>'.repeat(3000)}</ul>`);
    const page = await browser.read();
    expect(page.whole).toBe(false);
    expect(page.outline.length).toBeLessThan(24_000);
    expect(page.outline.split('\n').at(-1)).toBe('  - listitem: 하나의 긴 목록 항목');
});
