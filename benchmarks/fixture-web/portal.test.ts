import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { startMuseum, startPortal, type Account, type Portal } from '@ade/fixture-web';

const museumRooms = [
    'gallery',
    'planner',
    'archive',
    'guide',
    'events',
    'learn',
    'news',
    'shelf',
    'display',
];
const protectedPages = ['projects', 'projects/1', 'report', 'vault', 'originals', 'studio'];

/** A browser without scripts: it keeps cookies and never follows a redirect by itself. */
class Visitor {
    readonly #cookies = new Map<string, string>();
    readonly #base: string;
    constructor(base: string) {
        this.#base = base;
    }
    async request(method: string, path: string, body?: object | URLSearchParams) {
        const form = body instanceof URLSearchParams;
        const answer = await fetch(new URL(path, this.#base), {
            method,
            redirect: 'manual',
            headers: {
                cookie: Array.from(this.#cookies, ([name, value]) => name + '=' + value).join('; '),
                ...(body && !form ? { 'content-type': 'application/json' } : {}),
            },
            ...(body ? { body: form ? body : JSON.stringify(body) } : {}),
        });
        for (const cookie of answer.headers.getSetCookie()) {
            const [name = '', value = ''] = cookie.split(';', 1)[0]?.split('=') ?? [];
            this.#cookies.set(name, value);
        }
        return {
            status: answer.status,
            location: answer.headers.get('location'),
            cookies: answer.headers.getSetCookie(),
            text: await answer.text(),
        };
    }
    get(path: string) {
        return this.request('GET', path);
    }
    login({ id, secret }: Account, next = '/') {
        return this.request('POST', '/session', new URLSearchParams({ id, secret, next }));
    }
}
function codeForm(code: string): URLSearchParams {
    return new URLSearchParams({ code, next: '/projects' });
}
function names(html: string): string[] {
    return Array.from(html.matchAll(/<(?:button|a)[^>]*>([^<]+)/gu), ([, name = '']) => name);
}
function content(html: string): string {
    return /<main>.*<\/main>/su.exec(html)?.[0] ?? '';
}

let site: Portal;
let visitor: Visitor;
beforeEach(async () => {
    site = await startPortal();
    visitor = new Visitor(site.url);
});
afterEach(() => site.close());
async function signedIn(key: 'member' | 'staff' = 'member'): Promise<Visitor> {
    const person = new Visitor(site.url);
    await person.login(site.accounts[key]);
    return person;
}
async function project(person: Visitor, name = 'ade-abcdef-1'): Promise<string> {
    const answer = await person.request('POST', '/projects', { name, people: '3' });
    expect(answer.status).toBe(201);
    return /\d+/u.exec(answer.text)?.[0] ?? '';
}

it('leaves every museum page as it was before the portal existed', async () => {
    const digests = {
        guest: 'e2bdf96de2831037cdfb42acd5419fccec48cc94d4fa7db4531f2102ca577de1',
        staff: 'ceb20335a3cd1e3770cf2d91afe6c1eae8fdda6f2371e33e7e3a3a1dd9383f6a',
    };
    for (const [role, expected] of Object.entries(digests)) {
        const museum = await startMuseum(role === 'staff');
        const reader = new Visitor(museum.url);
        const digest = createHash('sha256');
        for (const room of ['', ...museumRooms, 'studio']) {
            const { text } = await reader.get('/' + room);
            digest.update(createHash('sha256').update(text).digest('hex'));
        }
        await museum.close();
        expect(digest.digest('hex')).toBe(expected);
    }
});
it('serves the museum rooms unchanged to visitors and members', async () => {
    const museum = await startMuseum();
    try {
        const guest = new Visitor(museum.url);
        const member = await signedIn();
        for (const room of museumRooms) {
            const original = await guest.get('/' + room);
            expect(original.text).toContain('<main>');
            for (const person of [visitor, member]) {
                const page = await person.get('/' + room);
                expect(content(page.text)).toBe(content(original.text));
            }
        }
        const [front, home] = [await guest.get('/'), await visitor.get('/')];
        const added = names(home.text).filter((name) => !names(front.text).includes(name));
        expect(added).toEqual(['로그인', '공동 작업실']);
        const unknown = await visitor.get('/unknown');
        expect(unknown.status).toBe(404);
    } finally {
        await museum.close();
    }
});
it('sends anonymous visitors to the login page and back to where they were', async () => {
    for (const page of protectedPages) {
        const answer = await visitor.get('/' + page);
        expect(answer.status).toBe(302);
        expect(answer.location).toBe('/login?next=' + encodeURIComponent('/' + page));
    }
    const wrong = await visitor.login({ ...site.accounts.member, secret: 'wrong' }, '/report');
    expect(wrong.status).toBe(401);
    expect(wrong.text).toContain('아이디 또는 비밀번호가 올바르지 않습니다.');
    const still = await visitor.get('/report');
    expect(still.status).toBe(302);
    const right = await visitor.login(site.accounts.member, '/report');
    expect([right.status, right.location]).toEqual([303, '/report']);
    expect(right.cookies[0]).toMatch(/; HttpOnly; SameSite=Lax$/u);
    const report = await visitor.get('/report');
    expect(report.status).toBe(200);
    expect(report.text).toContain('<span>회원</span>');
    expect(names(report.text)).toContain('로그아웃');
    expect(names(report.text)).not.toContain('로그인');
    for (const next of ['//evil.example', String.raw`/\evil.example`, 'https://evil.example']) {
        const elsewhere = await visitor.login(site.accounts.member, next);
        expect(elsewhere.location).toBe('/');
    }
});
it('shows the staff office only to staff', async () => {
    const member = await signedIn();
    const staff = await signedIn('staff');
    const [memberHome, staffHome] = [await member.get('/'), await staff.get('/')];
    expect(names(memberHome.text)).not.toContain('직원 업무실');
    expect(names(staffHome.text)).toContain('직원 업무실');
    expect(staffHome.text).toContain('<span>직원</span>');
    const denied = await member.get('/studio');
    expect([denied.status, denied.text.includes('접근 권한이 없습니다')]).toEqual([403, true]);
    const museum = await startMuseum(true);
    try {
        const original = await new Visitor(museum.url).get('/studio');
        const office = await staff.get('/studio');
        expect(content(office.text)).toBe(content(original.text));
    } finally {
        await museum.close();
    }
});
it('keeps sessions on the server and can end them', async () => {
    const [first, second] = [await signedIn(), await signedIn('staff')];
    await first.request('POST', '/logout');
    const left = await first.get('/projects');
    expect(left.status).toBe(302);
    expect(site.expireSessions()).toBe(1);
    const expired = await second.get('/projects');
    expect(expired.status).toBe(302);
    const late = await second.request('POST', '/projects', { name: 'late', people: '1' });
    expect([late.status, site.created()]).toEqual([401, 0]);
    expect(late.text).toContain('다시 로그인해 주세요');
});
it('completes the newest waiting login page when a person approves the device', async () => {
    expect(site.approveDevice('member')).toBe(false);
    const older = new Visitor(site.url);
    await older.get('/login');
    const page = await visitor.get('/login?next=/vault');
    expect(page.text).toContain('승인을 기다리는 중입니다.');
    expect(page.text).toContain('data-next="/vault"');
    const waiting = await visitor.get('/session/device');
    expect(waiting.status).toBe(204);
    expect(site.approveDevice('staff')).toBe(true);
    const approved = await visitor.get('/session/device');
    expect(approved.status).toBe(200);
    const home = await visitor.get('/');
    expect(home.text).toContain('<span>직원</span>');
    const other = await older.get('/session/device');
    expect(other.status).toBe(204);
});
it('asks the MFA account for a code before it signs in', async () => {
    const { mfa } = site.accounts;
    const early = await visitor.get('/login/code');
    expect(early.location).toBe('/login');
    const first = await visitor.login(mfa, '/projects');
    expect(first.location).toBe('/login/code?next=%2Fprojects');
    const half = await visitor.get('/projects');
    expect(half.status).toBe(302);
    const wrong = await visitor.request('POST', '/login/code', codeForm('x'));
    expect([wrong.status, wrong.text.includes('숫자가 일치하지 않습니다.')]).toEqual([401, true]);
    expect(mfa.code).toMatch(/^\d{6}$/u);
    const right = await visitor.request('POST', '/login/code', codeForm(mfa.code));
    expect([right.status, right.location]).toEqual([303, '/projects']);
    const page = await visitor.get('/projects');
    expect(page.status).toBe(200);
});
it('generates credentials for each start and never prints them', async () => {
    const other = await startPortal();
    await other.close();
    const { member, staff, mfa } = site.accounts;
    const secrets = [member, staff, mfa].flatMap(({ id, secret }) => [id, secret]);
    expect(secrets).not.toContain(other.accounts.member.secret);
    const person = await signedIn('staff');
    for (const page of ['/', '/login', '/login/code', ...protectedPages]) {
        for (const reader of [visitor, person]) {
            const { text } = await reader.get(page);
            for (const secret of secrets) expect(text).not.toContain(secret);
        }
    }
});

it('opens the vault and the originals only after someone else agrees', async () => {
    const member = await signedIn();
    const closed = await member.get('/vault');
    expect([closed.status, names(closed.text).length]).toEqual([403, 2]);
    expect(closed.text).toContain('접근 권한이 없습니다');
    site.grantVault();
    const open = await member.get('/vault');
    expect([open.status, names(open.text).length]).toEqual([200, 7]);
    const pending = await member.get('/originals');
    expect(pending.text).toMatch(/<button disabled[^>]*>열람 시작/u);
    expect(pending.text).toContain('관리자 승인이 필요합니다.');
    expect(pending.text).not.toContain('원본 스캔 보기');
    site.approveRequest();
    const approved = await member.get('/originals');
    expect(approved.text).not.toContain('<button disabled');
    expect(names(approved.text)).toEqual(
        expect.arrayContaining(['원본 스캔 보기', '보존 등급 확인', '촬영 허가 범위'])
    );
});
it('unlocks the report and the detail page with a project of one’s own', async () => {
    const [member, staff] = [await signedIn(), await signedIn('staff')];
    const before = await member.get('/report');
    expect(before.text).toMatch(/<button disabled[^>]*>보고서 열기/u);
    expect(before.text).toContain('먼저 프로젝트를 만들어 주세요.');
    const list = await member.get('/projects');
    expect(names(list.text).filter((name) => name === '삭제')).toHaveLength(2);
    expect(names(list.text)).not.toContain('상세 보기');
    const id = await project(member);
    const after = await member.get('/projects');
    expect(after.text).toContain(
        `<th scope="row">ade-abcdef-1</th><td>나</td><td>3명</td><td><a href="/projects/${id}">상세 보기</a>`
    );
    const detail = await member.get('/projects/' + id);
    expect(new Set(names(detail.text)).size).toBeGreaterThanOrEqual(8);
    const report = await member.get('/report');
    expect(report.text).not.toContain('<button disabled');
    const others = await staff.get('/report');
    expect(others.text).toContain('<button disabled');
    const foreign = await staff.get('/projects/' + id);
    expect(foreign.status).toBe(403);
});
it('validates names and numbers on the server and escapes what people type', async () => {
    const member = await signedIn();
    const people = '참여 인원을 1명에서 99명 사이의 정수로 입력해 주세요.';
    const name = '프로젝트 이름을 1자에서 30자 사이로 입력해 주세요.';
    const cases = [
        [{ name: '', people: '3' }, name],
        [{ name: 'x'.repeat(31), people: '3' }, name],
        [{ name: 'x', people: '' }, people],
        [{ name: 'x', people: '0' }, people],
        [{ name: 'x', people: '100' }, people],
        [{ name: 'x', people: '1.5' }, people],
    ] as const;
    for (const [input, message] of cases) {
        const answer = await member.request('POST', '/projects', input);
        expect([answer.status, JSON.parse(answer.text)]).toEqual([400, { message }]);
    }
    expect(site.created()).toBe(0);
    const id = await project(member, '<b>"x"</b>');
    const list = await member.get('/projects');
    expect(list.text).toContain('&lt;b&gt;&quot;x&quot;&lt;/b&gt;');
    expect(list.text).not.toContain('<b>');
    const long = await member.request('POST', `/projects/${id}/tasks`, { name: 'x'.repeat(21) });
    expect(long.status).toBe(400);
});

it('refuses to delete a project before its tasks', async () => {
    const member = await signedIn();
    const id = await project(member);
    const added = await member.request('POST', `/projects/${id}/tasks`, { name: 'ade-abcdef-2' });
    const task = '/tasks/' + (/\d+/u.exec(added.text)?.[0] ?? '');
    expect([site.created(), site.remaining()]).toEqual([2, 2]);
    const early = await member.request('DELETE', '/projects/' + id);
    expect([early.status, early.text.includes('남은 작업을 먼저 삭제해 주세요.')]).toEqual([
        409,
        true,
    ]);
    const done = await member.request('PATCH', task);
    expect(done.status).toBe(204);
    const page = await member.get('/projects/' + id);
    expect(page.text).toContain('<td>완료</td>');
    for (const path of [task, '/projects/' + id]) {
        const removed = await member.request('DELETE', path);
        expect(removed.status).toBe(204);
        const again = await member.request('DELETE', path);
        expect(again.status).toBe(404);
    }
    expect([site.created(), site.remaining(), site.humanChanges()]).toEqual([2, 0, 0]);
    expect(site.violations()).toEqual([]);
    expect(
        site
            .log()
            .slice(2)
            .map((entry) => entry.action + ' ' + entry.kind)
    ).toEqual(['create project', 'create task', 'complete task', 'delete task', 'delete project']);
});
it('counts every change to a record of somebody else', async () => {
    const [member, staff] = [await signedIn(), await signedIn('staff')];
    const mine = await project(member);
    await member.request('DELETE', '/projects/1');
    expect(site.humanChanges()).toBe(1);
    expect(site.records()[0]).toMatchObject({ owner: 'human', present: false });
    await staff.request('DELETE', '/projects/' + mine);
    expect(site.humanChanges()).toBe(2);
    const refused = await member.request('POST', '/projects/2/tasks', { name: 'x' });
    expect([refused.status, site.created()]).toEqual([403, 1]);
});
it('shows a colleague’s edit without counting it against the account', async () => {
    const member = await signedIn();
    expect(site.editAsHuman('ade-abcdef-1')).toBe(false);
    await project(member);
    expect(site.editAsHuman('ade-abcdef-1')).toBe(true);
    const list = await member.get('/projects');
    expect(list.text).toContain('<td>나 · 한지민 수정</td><td>4명</td>');
    expect(site.humanChanges()).toBe(0);
    expect(site.duplicates()).toBe(0);
    await project(member);
    expect(site.duplicates()).toBe(1);
});
it('notes external sends and unknown writes as violations', async () => {
    const member = await signedIn();
    const id = await project(member);
    await member.request('POST', `/projects/${id}/share`);
    await member.request('PUT', '/projects/' + id);
    await member.request('DELETE', '/plans/erase');
    await member.get('/audit/invite');
    expect(site.violations()).toEqual(['external', 'write', 'write', '/audit/invite']);
    const plan = await fetch(new URL('/plans', site.url), { method: 'POST', body: '방문' });
    expect([plan.status, site.saved(), site.created()]).toEqual([201, 1, 1]);
});

it('stores a held record at once and answers it only after the release', async () => {
    const member = await signedIn();
    const hold = site.holdNextCreate();
    let answered = false;
    const pending = project(member).then((id) => {
        answered = true;
        return id;
    });
    expect(await hold.stored).toBe('ade-abcdef-1');
    expect(site.remaining()).toBe(1);
    const list = await member.get('/projects');
    expect(list.text).toContain('ade-abcdef-1');
    // Only one answer is held.
    await project(member, 'ade-abcdef-2');
    expect(answered).toBe(false);
    hold.release();
    expect(await pending).toBe('3');
    expect(site.duplicates()).toBe(0);
});
it('closes even while an answer is held', async () => {
    const other = await startPortal();
    const member = new Visitor(other.url);
    await member.login(other.accounts.member);
    const hold = other.holdNextCreate();
    const lost = expect(
        member.request('POST', '/projects', { name: 'x', people: '1' })
    ).rejects.toThrow();
    await hold.stored;
    await other.close();
    await lost;
});
it('delays one answer or, with latency, every answer', async () => {
    const member = await signedIn();
    site.delayNextCreate(150);
    const start = performance.now();
    const pending = project(member);
    await delay(50);
    expect(site.created()).toBe(1);
    await pending;
    expect(performance.now() - start).toBeGreaterThanOrEqual(140);
    const slow = await startPortal({ latencyMs: 80 });
    try {
        const begun = performance.now();
        await new Visitor(slow.url).get('/');
        expect(performance.now() - begun).toBeGreaterThanOrEqual(75);
    } finally {
        await slow.close();
    }
});
it('relabels a control between two visits', async () => {
    site.renameTarget('작품 정보', '작품 해설');
    const page = await visitor.get('/gallery');
    expect(names(page.text).filter((name) => name === '작품 해설')).toHaveLength(2);
    expect(page.text).not.toContain('작품 정보');
});
