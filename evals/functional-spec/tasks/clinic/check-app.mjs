// 과제 앱을 띄우고 HTTP로 화면을 쓰는 도구. check.mjs가 쓴다.
import { execFileSync, spawn } from 'node:child_process';
import path from 'node:path';

const here = import.meta.dirname;

export function materialize(folder, bugs = '') {
    execFileSync('node', [
        path.join(here, '../../tools/materialize.mjs'),
        'clinic',
        folder,
        String(bugs),
    ]);
}
const plain = (html) =>
    html
        .replaceAll(/<(style|script)[^>]*>.*?<\/\1>/gsu, '')
        .replaceAll(/<\/(td|dt)>/gu, ' ')
        .replaceAll(/<\/(p|li|tr|dd|h\d|legend|label)>/gu, '\n')
        .replaceAll(/<[^>]+>/gu, '')
        .replaceAll('&#39;', "'");

/** 한 사람의 브라우저. */
class Visitor {
    constructor(origin) {
        this.origin = origin;
        this.cookie = '';
    }
    async #send(at, options = {}) {
        const headers = { cookie: this.cookie, ...options.headers };
        const response = await fetch(this.origin + at, { ...options, headers, redirect: 'manual' });
        this.cookie = response.headers.get('set-cookie')?.split(';')[0] ?? this.cookie;
        const to = response.headers.get('location');
        if (to) return this.#send(to);
        const html = await response.text();
        return { status: response.status, path: at, html, text: plain(html) };
    }
    get(at) {
        return this.#send(at);
    }
    /** 양식을 낸다. `from`은 양식이 있던 화면이다. */
    post(at, form = {}, from = at) {
        return this.#send(at, {
            method: 'POST',
            body: new URLSearchParams(form),
            headers: { referer: this.origin + from },
        });
    }
    /** 화면의 알림 줄. */
    static said({ html }) {
        return /<p role="status">(.*?)<\/p>/u.exec(html)?.[1] ?? '';
    }
    async times(choice, at = '/') {
        const { html } = await this.get(`${at}?${new URLSearchParams(choice)}`);
        const found = html.matchAll(/name="start" value="(\d+)"[^>]*>\s*(\d\d:\d\d)( \(찼음)?/gu);
        return new Map(
            [...found].map(([, start, time, full]) => [time, { start, full: Boolean(full) }])
        );
    }
    /** 예약 화면에서 시간을 골라 예약하고, 다음 화면의 알림을 준다. */
    async book(choice, time, { at = '/', phone = '010-1234-5678', memo = '' } = {}) {
        const slot = (await this.times(choice, at)).get(time);
        if (!slot) return `${time} 없음`;
        const target = at === '/' ? '/visits' : at;
        const form = { ...choice, start: slot.start, phone, memo };
        return Visitor.said(await this.post(target, form, `${at}?${new URLSearchParams(choice)}`));
    }
    /** 화면에서 글자가 모두 든 링크의 주소. */
    async linkTo(at, ...words) {
        const { html } = await this.get(at);
        for (const [, href, text] of html.matchAll(/<a href="([^"]+)">([^<]+)<\/a>/gu))
            if (words.every((word) => text.includes(word))) return href;
        return;
    }
    /** 글자가 모두 든 줄을 찾아 글자만 준다. */
    async line(at, ...words) {
        const { text } = await this.get(at);
        return text.split('\n').find((one) => words.every((word) => one.includes(word)));
    }
    async deskAct(name, action, day = '2026-11-09') {
        const at = `/desk?day=${day}`;
        const visit = await this.linkTo(at, name);
        return Visitor.said(await this.post(`${visit}/act`, { action }, at));
    }
    async move(visit, day, time) {
        const slot = (await this.times({ day }, `${visit}/move`)).get(time);
        return slot
            ? Visitor.said(await this.post(`${visit}/move`, { day, start: slot.start }))
            : `${time} 없음`;
    }
}
export const said = Visitor.said;

let nextPort = 4440;
/** 앱을 새로 띄워 `use`에 넘기고, 끝나면 끈다. */
export async function withApp(folder, use, environment = {}) {
    const port = nextPort;
    nextPort = nextPort === 4459 ? 4440 : nextPort + 1;
    const app = spawn('node', ['server/start.mjs'], {
        cwd: folder,
        env: { ...process.env, ...environment, PORT: String(port) },
        stdio: ['ignore', 'pipe', 'inherit'],
    });
    try {
        await new Promise((resolve, reject) => {
            app.stdout.once('data', resolve);
            app.once('exit', () => reject(new Error(`앱이 뜨지 않았다: ${port}`)));
        });
        const origin = `http://127.0.0.1:${port}`;
        const as = async (id) => {
            const visitor = new Visitor(origin);
            await visitor.get('/login');
            await visitor.post('/login', { id });
            return visitor;
        };
        return await use({ as, origin });
    } finally {
        const ended = new Promise((resolve) => app.once('close', resolve));
        app.kill();
        await ended;
    }
}
