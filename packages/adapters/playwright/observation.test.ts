import { randomUUID } from 'node:crypto';
import { createServer, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { ActionSpec, Effect, InputChoice, Observation, Scope } from '@ade/contracts';
import { PlaywrightAdapter } from './index.js';

const loginForm = `<title>Sign in</title><h1>Welcome back</h1><p>You must sign in first.</p>
<form method="post" action="/login"><label>User <input name="user" value="prefilled-user"></label>
<label>Password <input type="password" name="pass" value="prefilled-pass"></label><button>Log in</button></form>
<a href="/help">Help</a><a href="/login?forgot=1">Forgot</a>`;
const list = `<main><h1>Tasks</h1>
<nav><ul><li><a href="/help">Help</a></li><li><a href="/about">About</a> | </li></ul></nav>
<ul id="tasks"><li>Buy milk <button>Remove</button></li><li><span>Call Kim</span>
 <button>Remove</button><ul><li>Nested note <button>Pin</button></li></ul></li></ul>
<div role="list"><div role="listitem">Paper <button>Fold</button></div></div>
<ul><li><label><input type="checkbox">Large text</label></li></ul>
<ul><li><input type="checkbox" aria-label="Done"><label>Walk the dog</label><button>Drop</button></li></ul>
<table><tr><td>Row one</td><td><button>Edit</button></td></tr></table></main>`;
const titled = `<main><h1>Library</h1>
<nav aria-label="Site"><ul><li><a href="/help">Help</a></li>
<li><a href="/about">About</a><ul><li><a href="/team">Team</a></li></ul></li></ul></nav>
<ul><li><a href="/books/1">First book</a><button>Delete</button></li>
<li><a href="/books/2">Second book</a><button>Delete</button><a href="/edit/2">Change</a></li>
<li><h3><a href="/books/3">Third book</a></h3><button>Delete</button></li>
<li><a href="/books/4"></a><button>Lonely</button></li></ul>
<table><tr><td><input type="checkbox" aria-label="Mark"></td><td><a href="/rows/1">Linked row</a></td><td><button>Archive</button></td></tr></table>
<article><header><h2>Story</h2></header><button>Hide</button></article></main>`;
const markers = `<main><h1>Records</h1>
<ul><li><b>ade-abcdef-1</b> 100 200 300 <span>ade-abcdef-1</span> <button>Remove</button></li>
<li>ade-abcdef-12 <button>Remove</button></li><li hidden>ade-abcdef-1</li></ul>
<article><h2>ade-abcdef-3</h2><p>Copy of ade-abcdef-3</p></article>
<table><tr><td>ade-abcdef-3</td><td>open</td></tr></table>
<p role="status">Could not save ade-abcdef-4</p>
<input value="ade-abcdef-5" aria-label="Title"><textarea aria-label="Body">ade-abcdef-5</textarea>
<select aria-label="Pick"><option>ade-abcdef-5</option></select></main>`;
const inputs = `<form aria-label="Item" onsubmit="return false">
<label>Name <input id="name" required minlength="3" maxlength="6"></label>
<label>Amount <input type="number" min="1" max="5" step="1"></label>
<label>Note <textarea></textarea></label><output id="seen"></output></form>
<script>document.querySelector('textarea').addEventListener('input', (e) => {
 document.querySelector('#seen').textContent = 'Length ' + e.target.value.length; });</script>`;
// A visitor chooses a password to change or remove the text later. The button stands outside the form.
const board = `<h1>후기</h1><button onclick="openForm()">구매평 작성</button><div id="box"></div><script>
async function openForm() { const reply = await fetch('/board/form', { method: 'POST' }); box.innerHTML = await reply.text(); }</script>`;
const post = `<form><input name="nick" placeholder="작성자"><input type="password" name="password" value="guest-pass" placeholder="비밀번호">
<textarea name="body" placeholder="내용"></textarea></form><button>등록</button>`;
const comment = `<header><a href="/login">로그인</a></header><h1>글</h1><section aria-label="댓글"><div><input placeholder="작성자">
<input type="password" placeholder="비밀번호"></div><textarea placeholder="댓글"></textarea><button>등록</button></section>`;
const signIn =
    '<input name="user" aria-label="User"><input type="password" name="pass" aria-label="Pass">';
const guest =
    '<input placeholder="작성자"><input type="password" placeholder="비밀번호"><textarea placeholder="내용"></textarea>';
const question = '<form><textarea aria-label="Question"></textarea><button>문의</button></form>';
// Every button named like this would send a text that nobody can remove later.
const unanswered: Record<string, string> = {
    '/guest/inside': `<form>${guest}<button>등록</button></form>`,
    '/guest/beside': `<header><form><input type="search" aria-label="Find"><button>검색</button></form></header>
<div><form>${guest}</form><button>사진 추가</button></div><div><a href="javascript:;">등록</a></div>`,
    '/guest/owner': `<form id="note">${guest}<button>굵게</button></form><button type="submit" form="note">등록</button>`,
    '/guest/enter': `<form>${guest}<input type="submit" style="display:none"></form><button>등록</button>`,
    '/guest/two': `<section aria-label="댓글"><form>${guest}<button>등록</button></form></section>
<section aria-label="답글"><form>${guest}<button>등록</button></form></section>`,
    '/guest/loose': `<section><div>${guest}<button aria-label="Show">*</button></div><button>등록</button></section>`,
    '/guest/text': `<form>${guest.replace('type="password"', 'type="tel"')}<button>등록</button></form>`,
    '/guest/twice': `<form><input type="password" aria-label="비밀번호 확인">${guest}<button>등록</button></form>`,
};
const walls: Record<string, string> = {
    '/terms': `<form>${signIn}<textarea readonly>Terms</textarea><button>Go</button></form>`,
    '/robots': `<form>${signIn}<textarea name="answer" style="display:none"></textarea><button>Go</button></form>`,
    '/contact': `<form>${signIn}<button>Go</button></form><form><textarea aria-label="Question"></textarea><button>Ask</button></form>`,
    '/drawn': `<header><a href="/login">Log in</a></header><main><div>${signIn}<div onclick="go()">Go</div></div>
<div><textarea aria-label="Question"></textarea><button>Ask</button></div></main>`,
    '/scripted': `<div>${signIn}<button>Log in</button></div><textarea aria-label="Question"></textarea>`,
};
const pages: Record<string, string> = {
    ...walls,
    ...unanswered,
    '/guest/others': `<form>${guest}<button>등록</button></form>${question}<section><button>찜하기</button></section>`,
    '/guest/parts': `<section>${guest}<button>등록</button></section><section><button>찜하기</button></section>`,
    '/guest/profile': `<form><input aria-label="이름"><input type="password" aria-label="새 비밀번호">
<input type="password" aria-label="새 비밀번호 확인"><button>저장</button></form>`,
    '/named': `<h1>Find</h1><form><input name="id" aria-label="아이디"><button>찾기</button></form>
<form aria-label="Again"><input name="id" aria-label="번호"><button>다시</button></form>`,
    '/board': board,
    '/board/form': post,
    '/comment': comment,
    '/editor': `<h1>글쓰기</h1><form><input type="password" aria-label="비밀번호"><div contenteditable aria-label="본문" role="textbox"></div><button>등록</button></form>`,
    '/': '<h1>Home</h1><a href="/help">Help</a>',
    '/help': '<h1>Help</h1><p>Read this page.</p>',
    '/login': loginForm,
    '/client-wall': `<h1>Loading</h1><script>location.replace('/login?next=/client-wall')</script>`,
    '/public':
        '<h1>Shop</h1><a href="/login?next=/public">Sign in</a><a href="/protected">Orders</a>',
    '/member': '<header><button>Log out</button></header><h1>Member</h1><button>로그인</button>',
    '/profile': `<button>Log out</button><h1>Change</h1><form><input type="password" autocomplete="new-password">
<input type="password" autocomplete="new-password"></form>`,
    '/lone': `<h1>Welcome</h1><button>Open</button><input type="password" value="loose-pass">`,
    '/signup': `<h1>Join</h1><form><input type="password"><input type="password"></form>`,
    '/code': `<title>Code</title><h1>Enter the code</h1><form><label>Verification code <input name="v"></label><button>Go</button></form>`,
    '/no-permission': '<h1>이 화면을 볼 권한이 없습니다</h1><button>Log out</button>',
    '/empty': `<h1>Projects</h1><p>No projects yet. Create a team first.</p><p>아직 등록된 프로젝트가 없습니다.</p>
<p style="display:none">No hidden rows found</p><p>Nothing here for alex@example.com is available</p><p>Just a sentence.</p>`,
    '/greeting': `<h1>김하늘님, 반갑습니다</h1><p>박바다 고객님의 주문이 없습니다.</p><p>sky_01 님의 쿠폰이 없습니다.</p>
<p>어머님과 선생님께 보낸 알림이 없습니다.</p><p>우리 회원님의 후기가 없습니다.</p><button>부모님 안내</button>`,
    '/dates': `<h1>Visit</h1><form><label>Day <input type="date" min="2026-01-01" max="2026-12-31"></label>
<label>Slot <input type="time" min="09:00" max="18:00"></label>
<label>Code <input min="010-1234-5678" maxlength="8"></label></form>`,
    '/list': list,
    '/titled': titled,
    '/markers': markers,
    '/inputs': inputs,
};
const redirects: Record<string, string> = {
    '/protected': '/login?next=/protected',
    '/one-time': '/login?token=abcdef',
    '/leave': '/logout',
};
const requests: string[] = [];
function serve(url: string, response: ServerResponse): void {
    const location = redirects[url];
    const denied: Record<string, number> = { '/secret': 403, '/unknown-user': 401 };
    if (location !== undefined) {
        response.writeHead(302, { location }).end();
        return;
    }
    const path = url.split('?')[0] ?? '/';
    response.writeHead(denied[path] ?? (path in pages ? 200 : 404), {
        'content-type': 'text/html; charset=utf-8',
    });
    response.end(pages[path] ?? '<h1>Page</h1>');
}
const web = createServer((request, response) => {
    const url = request.url ?? '/';
    requests.push(`${request.method ?? ''} ${url}`);
    if (request.method === 'POST' && url === '/items') {
        response.writeHead(303, { location: '/list' }).end();
        return;
    }
    serve(url, response);
});
const browser = new PlaywrightAdapter();
let origin = '';
function scope(): Scope {
    return {
        serviceId: 'observed',
        environment: 'sandbox',
        isolated: true,
        origin,
        role: 'guest',
        ai: false,
        screenshots: true,
        allow: ['read', 'ui', 'input', 'create', 'update', 'delete'],
        policyVersion: 2,
    };
}
async function see(path: string): Promise<Observation> {
    await browser.open(origin + path, scope());
    return browser.observe();
}
function find(page: Observation, name: string, kind: ActionSpec['kind'] = 'click'): ActionSpec {
    const action = page.actions.find((item) => item.name === name && item.kind === kind);
    if (!action) throw new Error('Missing ' + name);
    return action;
}
async function send(
    page: Observation,
    action: ActionSpec,
    effect: Effect,
    input?: InputChoice
): Promise<{ result: unknown; after: Observation }> {
    const result = await browser.dispatch(action, {
        revision: page.revision,
        attemptId: randomUUID(),
        candidateId: action.id,
        expiresAt: Date.now() + 5000,
        effect,
        ...(input === undefined ? {} : { input }),
    });
    return { result, after: await browser.observe() };
}
beforeAll(async () => {
    web.listen(0, '127.0.0.1');
    await once(web, 'listening');
    const address = web.address();
    if (address === null || typeof address === 'string') throw new Error('No port');
    origin = `http://127.0.0.1:${String(address.port)}`;
});
afterAll(async () => {
    await browser.close();
    web.close();
});

it('leaves pages without any session signal unchanged', async () => {
    const page = await see('/');
    expect(page).not.toHaveProperty('access');
    expect(page).not.toHaveProperty('notices');
});

it.each(['/protected', '/client-wall'])('reports the login wall behind %s', async (path) => {
    const page = await see(path);
    expect(page.access).toEqual({ kind: 'login-required', loginUrl: origin + '/login' });
    expect(page).toMatchObject({ url: origin + '/login', headings: [], summary: '', network: [] });
    // Only the harmless way out remains. Fields, submit and login links are not offered.
    expect(page.actions.map((action) => action.name)).toEqual(['Help']);
    expect(JSON.stringify(page)).not.toMatch(/prefilled|must sign in|Welcome/);
    expect(await browser.screenshot()).toBeUndefined();
});

it('observes a wall behind a link and still refuses session controls and login writes', async () => {
    const shop = await see('/public');
    expect(shop.access).toEqual({ kind: 'anonymous', loginUrl: origin + '/login' });
    const entry = find(shop, 'Sign in');
    expect(entry.sensitive).toBe(true);
    const refused = await send(shop, entry, 'read');
    expect(refused.result).toMatchObject({ status: 'rejected' });

    const again = await see('/public');
    const { result, after } = await send(again, find(again, 'Orders'), 'read');
    expect(result).toEqual({ status: 'sent' });
    expect(after.access?.kind).toBe('login-required');

    requests.length = 0;
    await expect(browser.open(origin + '/login', scope())).rejects.toThrow('blocked-navigation');
    await expect(browser.open(origin + '/one-time', scope())).rejects.toThrow('navigation-failed');
    await expect(browser.open(origin + '/leave', scope())).rejects.toThrow('navigation-failed');
    expect(requests).toEqual(['GET /one-time', 'GET /leave']);
});

it('never lets an approved write reach a login address', async () => {
    pages['/trap'] = `<h1>Trap</h1><button onclick="fetch('/login',{method:'POST'})">Go</button>
<form method="post" action="/items"><button>Store</button></form>`;
    const page = await see('/trap');
    requests.length = 0;
    const { result } = await send(page, find(page, 'Go'), 'create');
    expect(result).toEqual({ status: 'unknown', reason: 'blocked-network' });
    expect(requests).toEqual([]);

    // An approved form submission continues with the page it redirects to, and is sent once.
    const fresh = await see('/trap');
    requests.length = 0;
    const stored = await send(fresh, find(fresh, 'Store'), 'create');
    expect(stored.result).toEqual({ status: 'sent' });
    expect(stored.after.headings).toContain('Tasks');
    expect(requests).toEqual(['POST /items', 'GET /list']);
});

it('distinguishes signed-in, forbidden and one-time-code pages', async () => {
    const member = await see('/member');
    expect(member.access).toEqual({ kind: 'signed-in' });
    expect(find(member, 'Log out').sensitive).toBe(true);
    expect(find(member, '로그인').sensitive).toBe(true);
    const change = await see('/profile');
    expect(change.access).toEqual({ kind: 'signed-in' });
    const signup = await see('/signup');
    expect(signup.access).toBeUndefined();
    for (const path of ['/secret', '/unknown-user', '/no-permission']) {
        const page = await see(path);
        expect(page.access).toEqual({ kind: 'forbidden' });
    }
    const code = await see('/code');
    expect(code).toMatchObject({ access: { kind: 'mfa-required' }, actions: [], title: '' });
    expect(await browser.screenshot()).toBeUndefined();
});

it('keeps the rest of a page that shows a password field without a way to sign in', async () => {
    const page = await see('/lone');
    expect(page.access).toBeUndefined();
    expect(page.actions.map(({ name }) => name)).toContain('Open');
    expect(JSON.stringify(page)).not.toContain('loose-pass');
});
it('LOGIN-WALL-01 LOGIN-WALL-04 LOGIN-WALL-05 keeps a form for a text of a visitor apart from a login', async () => {
    const page = await see('/board');
    const { result, after } = await send(page, find(page, '구매평 작성'), 'create');
    expect(result).toEqual({ status: 'sent' });
    expect(after.access).toBeUndefined();
    expect(after.headings).toEqual(['후기']);
    expect(after.network).toEqual([{ method: 'POST', path: '/board/form', status: 200 }]);
    expect(find(after, '작성자', 'fill').sensitive).toBe(false);
    expect(find(after, '내용', 'fill').sensitive).toBe(false);
    expect(find(after, '등록')).toBeDefined();
    const secret = after.actions.filter(({ fieldType }) => fieldType === 'password');
    expect(secret.map(({ sensitive }) => sensitive)).toEqual([true, true]);
    expect(JSON.stringify(after)).not.toContain('guest-pass');
    expect(await browser.screenshot()).toBeUndefined();
});
it('LOGIN-WALL-01 LOGIN-WALL-02 finds the text without a form element and in an editor', async () => {
    const page = await see('/comment');
    expect(page.access).toEqual({ kind: 'anonymous', loginUrl: origin + '/login' });
    expect(find(page, '댓글', 'fill').sensitive).toBe(false);
    const editor = await see('/editor');
    expect(editor.access).toBeUndefined();
});
it.each(Object.keys(walls))('LOGIN-WALL-03 still takes %s for a login', async (path) => {
    const page = await see(path);
    expect(page).toMatchObject({ access: { kind: 'login-required' }, actions: [], title: '' });
});
it.each(Object.keys(unanswered))(
    'LOGIN-WALL-06 marks what would send the form of %s',
    async (path) => {
        const page = await see(path);
        const buttons = page.actions.filter(
            ({ name, kind }) => name === '등록' && kind === 'click'
        );
        expect(buttons.length).toBeGreaterThan(0);
        expect(buttons.map(({ needsPassword }) => needsPassword)).toEqual(buttons.map(() => true));
    }
);
it('LOGIN-WALL-06 LOGIN-WALL-07 marks nothing that belongs to another form', async () => {
    const page = await see('/guest/others');
    const enter = page.actions.filter(({ key }) => key === 'Enter');
    const marked = [...enter, find(page, '등록')].filter(
        ({ needsPassword }) => needsPassword === true
    );
    expect(marked.map(({ name }) => name)).toEqual(['작성자', '[private]', '내용', '등록']);
    for (const name of ['문의', '찜하기'])
        expect(find(page, name)).not.toHaveProperty('needsPassword');
    const parts = await see('/guest/parts');
    expect(find(parts, '등록').needsPassword).toBe(true);
    expect(find(parts, '찜하기')).not.toHaveProperty('needsPassword');
    const profile = await see('/guest/profile');
    expect(find(profile, '저장')).not.toHaveProperty('needsPassword');
});
it('LOGIN-WALL-08 reads a form whose field is called id', async () => {
    const page = await see('/named');
    expect(find(page, '찾기').context).toBe('form');
    expect(find(page, '다시').context).toBe('form Again');
});
it('collects visible explanations without personal data', async () => {
    const page = await see('/empty');
    expect(page.notices).toEqual([
        'No projects yet. Create a team first.',
        '아직 등록된 프로젝트가 없습니다.',
        'Nothing here for [private] is available',
    ]);
});

it('hides the name of a person that a page greets, but not words that can mean anybody', async () => {
    const page = await see('/greeting');
    expect(JSON.stringify(page)).not.toMatch(/김하늘|박바다|sky_01/u);
    expect(page.headings).toEqual(['[private]님, 반갑습니다']);
    expect(page.notices).toEqual([
        '[private]님의 주문이 없습니다.',
        '[private]님의 쿠폰이 없습니다.',
        '어머님과 선생님께 보낸 알림이 없습니다.',
        '우리 회원님의 후기가 없습니다.',
    ]);
    expect(page.actions.map(({ name }) => name)).toEqual(['부모님 안내']);
});

it('names list items by their own text and keeps menus as they were', async () => {
    const page = await see('/list');
    const contexts = (name: string) =>
        page.actions.filter((item) => item.name === name).map((item) => item.context);
    expect(contexts('Remove')).toEqual(['li Buy milk', 'li Call Kim']);
    expect(page.actions.some((item) => item.ambiguous)).toBe(false);
    expect(contexts('Pin')).toEqual(['li Call Kim / li Nested note']);
    expect(contexts('Fold')).toEqual(['listitem Paper']);
    expect(contexts('Drop')).toEqual(['li Walk the dog']);
    expect(contexts('Large text')).toEqual(['']);
    expect(contexts('Help')).toEqual(['nav']);
    expect(contexts('About')).toEqual(['nav']);
    expect(contexts('Edit')).toEqual(['tr Row one']);
});

it('names a record after its link or heading but leaves navigation entries alone', async () => {
    const page = await see('/titled');
    const contexts = (name: string) =>
        page.actions.filter((item) => item.name === name).map((item) => item.context);
    expect(contexts('Delete')).toEqual(['li First book', 'li Second book', 'li Third book']);
    expect(contexts('Change')).toEqual(['li Second book']);
    // The title itself and plain or nested menu entries keep the context they always had.
    for (const name of ['First book', 'Second book', 'Third book', 'Lonely'])
        expect(contexts(name)).toEqual(['']);
    for (const name of ['Help', 'About', 'Team']) expect(contexts(name)).toEqual(['nav Site']);
    expect(contexts('Archive')).toEqual(['tr Linked row']);
    expect(contexts('Linked row')).toEqual(['tr']);
    expect(contexts('Hide')).toEqual([expect.stringMatching(/^article Story/)]);
});

it('counts a marker once per record and never inside fields or announcements', async () => {
    const page = await see('/markers');
    expect(page.actions.find((item) => item.name === 'Remove')?.context).toContain('ade-abcdef-1 ');
    const first = await browser.locate('ade-abcdef-1');
    expect(first.matches).toBe(1);
    expect(first.regions[0]).toMatch(/^ade-abcdef-1 .*ade-abcdef-1/);
    expect(await browser.locate('ade-abcdef-3')).toMatchObject({
        matches: 2,
        regions: ['ade-abcdef-3 Copy of ade-abcdef-3', 'ade-abcdef-3 open'],
    });
    for (const absent of ['ade-abcdef-4', 'ade-abcdef-5', 'ade-abcdef-9'])
        expect(await browser.locate(absent)).toEqual({ matches: 0, regions: [] });
    for (const invalid of ['', '.*', 'ade-abcdef-1"]', 'ADE-abcdef-1'])
        await expect(browser.locate(invalid)).rejects.toThrow('invalid-marker');
});

function choose(partition: InputChoice['partition'], value: string): InputChoice {
    return { partition, value };
}
it('keeps the limits of date fields, but no numbers that could identify somebody', async () => {
    const page = await see('/dates');
    const rules = (name: string) => find(page, name, 'fill').constraints;
    expect(rules('Day')).toEqual(['min=2026-01-01', 'max=2026-12-31']);
    expect(rules('Slot')).toEqual(['min=09:00', 'max=18:00']);
    expect(rules('Code')).toEqual(['min=[private]', 'maxlength=8']);
});
it('fills exactly the given partition and reports violated constraints', async () => {
    let page = await see('/inputs');
    const step = async (name: string, input?: InputChoice) => {
        const { result, after } = await send(page, find(page, name, 'fill'), 'input', input);
        page = after;
        return { result, field: find(after, name, 'fill') };
    };
    const short = await step('Name', choose('below-minimum', 'ab'));
    expect(short).toMatchObject({ result: { status: 'sent' }, field: { invalid: true } });
    const exact = await step('Name', choose('minimum', 'abc'));
    expect(exact.field).toMatchObject({ filled: true });
    expect(exact.field).not.toHaveProperty('invalid');
    const long = await step('Name', choose('too-long', 'abcdefg'));
    expect(long.result).toEqual({ status: 'rejected', reason: 'input-refused' });
    expect(long.field).toEqual(exact.field);
    const empty = await step('Name', choose('empty', ''));
    expect(empty).toMatchObject({ result: { status: 'sent' }, field: { filled: false } });
    expect(empty.field).not.toHaveProperty('invalid');
    for (const [partition, value] of [
        ['above-maximum', '6'],
        ['fraction', '1.5'],
    ] as const) {
        const { field } = await step('Amount', choose(partition, value));
        expect(field.invalid).toBe(true);
    }
    const sample = await step('Amount');
    expect(sample.field).not.toHaveProperty('invalid');
    await step('Note', { partition: 'valid', value: 'ade-abcdef-7 note', marker: 'ade-abcdef-7' });
    expect(page.summary + JSON.stringify(page)).not.toContain('ade-abcdef-7');
});
