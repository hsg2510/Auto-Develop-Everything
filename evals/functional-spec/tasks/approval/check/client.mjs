import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import path from 'node:path';

const root = path.join(import.meta.dirname, '../../..');
let turn = 0;

function textOf(html) {
    const main = /<main>([\s\S]*)<\/main>/u.exec(html)?.[1] ?? html;
    return main
        .replaceAll(/<[^>]+>/gu, ' ')
        .replaceAll(/\s+/gu, ' ')
        .trim();
}
class Page {
    constructor(response, html) {
        this.status = response.status;
        this.path = new URL(response.url).pathname;
        this.html = html;
        this.text = textOf(html);
    }
    /** `<dt>이름</dt>` 옆의 값. */
    value(name) {
        return new RegExp(`<dt>${name}</dt><dd>(.*?)</dd>`, 'u').exec(this.html)?.[1];
    }
    /** 말이 들어 있는 표의 한 줄. */
    row(word) {
        const rows = this.html.match(/<tr>[\s\S]*?<\/tr>/gu) ?? [];
        const found = rows.find((one) => one.includes(word));
        return found && textOf(found);
    }
    get notice() {
        return /<p role="status">(.*?)<\/p>/u.exec(this.html)?.[1] ?? '';
    }
    get line() {
        const list = /<ol aria-label="결재선">([\s\S]*?)<\/ol>/u.exec(this.html)?.[1] ?? '';
        return [...list.matchAll(/<li>(.*?)<\/li>/gu)].map(([, one]) => one);
    }
    get log() {
        return textOf(/<ol aria-label="처리 기록">([\s\S]*?)<\/ol>/u.exec(this.html)?.[1] ?? '');
    }
    get steps() {
        return this.line.map((one) => one.split(':')[0]).join(' ');
    }
    has(label) {
        return this.html.includes(`<button>${label}</button>`);
    }
}
/** 한 사람의 브라우저. */
class Person {
    #cookie = '';
    constructor(base, id) {
        this.base = base;
        this.id = id;
    }
    async #send(to, options = {}) {
        const response = await fetch(this.base + to, {
            ...options,
            redirect: 'manual',
            headers: { cookie: this.#cookie, referer: this.from ?? this.base, ...options.headers },
        });
        this.#cookie = response.headers.get('set-cookie')?.split(';')[0] ?? this.#cookie;
        const next = response.headers.get('location');
        if (next) return this.#send(next);
        this.from = this.base + to;
        return new Page(response, await response.text());
    }
    async enter() {
        await this.#send('/login');
        return this.post('/login', { id: this.id });
    }
    get(to) {
        return this.#send(to);
    }
    post(to, form = {}) {
        return this.#send(to, { method: 'POST', body: new URLSearchParams(form) });
    }
    async draft(kind, form) {
        const page = await this.post('/requests', { kind, ...base[kind], ...form });
        const id = /\/requests\/(\d+)/u.exec(page.path)?.[1];
        assert.ok(id, page.notice);
        return id;
    }
    submit(id) {
        return this.post(`/requests/${id}/submit`);
    }
    async ask(kind, form) {
        const id = await this.draft(kind, form);
        const page = await this.submit(id);
        assert.equal(page.notice, '제출했습니다.');
        return id;
    }
    open(id) {
        return this.get(`/requests/${id}`);
    }
    /** 화면을 열고 그 화면에 있는 폼으로 결재한다. */
    async decide(id, name, form = {}) {
        const page = await this.open(id);
        const version = /name="version" value="(\d+)"/u.exec(page.html)?.[1] ?? '';
        return this.post(`/requests/${id}/${name}`, { version, ...form });
    }
    async edit(id, kind, form) {
        return this.post(`/requests/${id}/edit`, { kind, ...base[kind], ...form });
    }
}
const spending = { vendor: '시험상점', usedOn: '2026-11-17', amount: '100000' };
const base = {
    expense: { title: '시험 신청', ...spending, category: '비품', receipt: 'T-1' },
    card: { title: '시험 카드', ...spending, cardNo: '1234' },
    trip: {
        title: '시험 출장',
        place: 'domestic',
        startOn: '2026-11-24',
        endOn: '2026-11-25',
        base: '100000',
    },
};

/** 앱을 만들고 띄운다. bugs를 주면 그 버그를 심는다. */
export async function openApp(folder, bugs = '') {
    const tool = path.join(root, 'tools/materialize.mjs');
    execFileSync(process.execPath, [tool, 'approval', folder, String(bugs)]);
    const port = 4400 + (turn++ % 20);
    const child = spawn(process.execPath, ['server/start.mjs'], {
        cwd: folder,
        env: { PATH: process.env.PATH, PORT: String(port) },
        stdio: ['ignore', 'pipe', 'inherit'],
    });
    const closed = new Promise((done) => child.once('exit', done));
    await Promise.race([
        new Promise((done) => child.stdout.once('data', done)),
        closed.then(() => {
            throw new Error(`${port}번 포트에 앱을 띄우지 못했다`);
        }),
    ]);
    const base = `http://127.0.0.1:${port}`;
    return {
        base,
        async as(id) {
            const person = new Person(base, id);
            await person.enter();
            return person;
        },
        async close() {
            child.kill();
            await closed;
        },
    };
}
