// 화면을 눌러 보는 작은 방문자와 앱을 띄우는 도구. 브라우저의 스크립트가 필요한 것은 Playwright로 본다.
import { spawn } from 'node:child_process';
import path from 'node:path';

const PORTS = Array.from({ length: 20 }, (_one, at) => 4460 + at);
const waiting = [];

async function port() {
    return PORTS.pop() ?? new Promise((resolve) => waiting.push(resolve));
}
function giveBack(number) {
    const next = waiting.shift();
    if (next) next(number);
    else PORTS.push(number);
}
const decode = (text) =>
    text
        .replaceAll('&lt;', '<')
        .replaceAll('&gt;', '>')
        .replaceAll('&quot;', '"')
        .replaceAll('&#39;', "'")
        .replaceAll('&amp;', '&');
const plain = (html) => decode(html.replaceAll(/<[^>]+>/gu, ' ').replaceAll(/\s+/gu, ' ')).trim();
const attribute = (tag, name) =>
    decode(new RegExp(`\\s${name}="([^"]*)"`, 'u').exec(tag)?.[1] ?? '');

export class Visitor {
    #cookie = '';
    constructor(base) {
        this.base = base;
        this.path = '/';
        this.html = '';
        this.status = 0;
    }
    async #send(to, body) {
        const headers = { cookie: this.#cookie, referer: this.base + this.path };
        const response = await fetch(this.base + to, {
            method: body ? 'POST' : 'GET',
            body,
            headers,
            redirect: 'manual',
        });
        this.#cookie = response.headers.get('set-cookie')?.split(';')[0] ?? this.#cookie;
        const next = response.headers.get('location');
        await (next ? response.arrayBuffer() : (this.html = await response.text()));
        this.status = response.status;
        if (next) return this.#send(next);
        this.path = to;
        return this;
    }
    open(to) {
        return this.#send(to);
    }
    /** 주소로 바로 보낸다. */
    post(to, fields = {}) {
        return this.#send(to, new URLSearchParams(fields));
    }
    /** row가 든 줄에서 이름이 label인 버튼을 누른다. */
    async press(label, { row = '', fill = {} } = {}) {
        for (const found of this.html.matchAll(/<form([^>]*)>(.*?)<\/form>/gsu)) {
            if (!found[2].includes(`<button>${label}</button>`)) continue;
            if (row && !this.#around(found.index).includes(row)) continue;
            const fields = this.#fields(found[2], attribute(found[1], 'id'), fill);
            const action = attribute(found[1], 'action') || this.path.split('?')[0];
            if (attribute(found[1], 'method') === 'post') return this.#send(action, fields);
            return this.#send(`${action}?${fields}`);
        }
        throw new Error(`버튼이 없다: ${label} ${row} (${this.path})`);
    }
    #around(at) {
        const start = Math.max(
            this.html.lastIndexOf('<tr>', at),
            this.html.lastIndexOf('<li>', at)
        );
        const end = this.html.slice(start).search(/<\/(?:tr|li)>/u);
        return plain(this.html.slice(start, start + end));
    }
    #fields(inside, id, fill) {
        const fields = new URLSearchParams();
        for (const [, text] of inside.matchAll(/<input type="hidden"([^>]*)>/gu))
            fields.append(attribute(text, 'name'), attribute(text, 'value'));
        for (const [, body] of inside.matchAll(/<label>(.*?)<\/label>/gsu))
            this.#field(fields, body, fill);
        if (id === '') return fields;
        for (const [box] of this.html.matchAll(new RegExp(`<input[^>]* form="${id}"[^>]*>`, 'gu')))
            if ((fill.고른책 ?? []).some((title) => attribute(box, 'aria-label').startsWith(title)))
                fields.append(attribute(box, 'name'), attribute(box, 'value'));
        return fields;
    }
    #field(fields, body, fill) {
        const select = /<select name="(\w+)">(.*)<\/select>/su.exec(body);
        const input = /<input[^>]*>/u.exec(body)?.[0] ?? '';
        const label = plain(body.replace(/<select.*<\/select>/su, ''));
        const wanted = fill[label];
        if (select) {
            const options = [...select[2].matchAll(/<option([^>]*)>(.*?)<\/option>/gu)];
            const chosen =
                options.find((one) =>
                    wanted === undefined
                        ? one[1].includes(' selected')
                        : decode(one[2]).startsWith(wanted)
                ) ?? (wanted === undefined ? options[0] : undefined);
            if (!chosen) throw new Error(`고를 것이 없다: ${label} ${wanted}`);
            fields.append(select[1], attribute(chosen[1], 'value'));
        } else if (input.includes('type="checkbox"')) {
            if (attribute(input, 'name') && (wanted ?? input.includes(' checked')))
                fields.append(attribute(input, 'name'), attribute(input, 'value'));
        } else fields.append(attribute(input, 'name'), wanted ?? attribute(input, 'value'));
    }
    get text() {
        return plain(this.html);
    }
    get main() {
        return plain(/<main>(.*)<\/main>/su.exec(this.html)?.[1] ?? this.html);
    }
    get menu() {
        return [
            ...(/<nav[^>]*>(.*?)<\/nav>/su.exec(this.html)?.[1] ?? '').matchAll(
                /<a[^>]*>(.*?)<\/a>/gu
            ),
        ]
            .map(([, name]) => name)
            .join(', ');
    }
    get notice() {
        return plain(/<p role="status">(.*?)<\/p>/su.exec(this.html)?.[1] ?? '');
    }
    /** 표와 목록의 줄 */
    get rows() {
        return [...this.html.matchAll(/<(tr|li)>(.*?)<\/\1>/gsu)].map(([, , inside]) =>
            plain(inside)
        );
    }
    row(words) {
        return this.rows.find((one) => one.includes(words)) ?? '';
    }
    options(label) {
        const found = new RegExp(`<label>${label} <select[^>]*>(.*?)</select>`, 'su').exec(
            this.html
        );
        return [...(found?.[1] ?? '').matchAll(/<option[^>]*>(.*?)<\/option>/gu)].map(([, name]) =>
            decode(name)
        );
    }
}

/** 앱을 띄워 work에 넘기고 끝나면 끈다. */
export async function using(folder, work) {
    const number = await port();
    const child = spawn('node', [path.join(folder, 'server/start.mjs')], {
        env: { ...process.env, PORT: String(number), APP_NOW: '2026-10-14T10:00:00+09:00' },
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    let trouble = '';
    child.stderr.on('data', (chunk) => (trouble += chunk));
    const ended = new Promise((resolve) => child.once('exit', resolve));
    try {
        await Promise.race([
            new Promise((resolve) => child.stdout.once('data', resolve)),
            ended.then(() => {
                throw new Error(`앱이 뜨지 않는다: ${trouble}`);
            }),
        ]);
        const base = `http://127.0.0.1:${number}`;
        const app = {
            base,
            folder,
            visit: () => new Visitor(base),
            as: async (name) => {
                const visitor = new Visitor(base);
                await visitor.open('/login');
                return visitor.press(name);
            },
            /** 사서가 하루를 times번 마감한다. */
            close: async (times = 1) => {
                const desk = await app.as('유하람');
                await desk.open('/desk/close');
                for (let left = times; left > 0; left -= 1) await desk.press('마감하기');
                return desk;
            },
        };
        const result = await work(app);
        if (trouble) throw new Error(`서버 오류: ${trouble}`);
        return result;
    } finally {
        child.kill();
        await ended;
        giveBack(number);
    }
}

/** 어긋난 것을 모두 모아 알려 준다. */
export function expect() {
    const wrong = [];
    return {
        wrong,
        has: (text, words) => {
            if (!text.includes(words)) wrong.push(`‘${words}’가 없다: ${text.slice(0, 260)}`);
        },
        not: (text, words) => {
            if (text.includes(words)) wrong.push(`‘${words}’가 있다: ${text.slice(0, 260)}`);
        },
        is: (seen, wanted) => {
            if (seen !== wanted) wrong.push(`‘${wanted}’가 아니라 ‘${seen}’`);
        },
    };
}
