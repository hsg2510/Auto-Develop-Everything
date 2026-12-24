// 앱을 띄우고 손님과 직원처럼 쓴다. 명세를 쓰는 agent에게 보여 주지 않는다.
import { spawn } from 'node:child_process';
import { once } from 'node:events';

const PORTS = { from: 4420, to: 4439 };
let port = PORTS.from;
const entities = { '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&amp;': '&' };

/** 화면 하나. `text`는 눈에 보이는 글, `notice`는 위에 뜬 알림이다. */
function pageOf(url, status, raw) {
    const text = raw
        .replaceAll(/<(style|script)>.*?<\/\1>/gsu, '')
        .replaceAll(/<option[^>]*>.*?<\/option>/gsu, '')
        .replaceAll(/<(?:li|p|h\d|tr|dt|section|form|table)\b/gu, '\n$&')
        .replaceAll(/<[^>]+>/gu, ' ')
        .replaceAll(/&(?:lt|gt|quot|#39|amp);/gu, (sign) => entities[sign])
        .replaceAll(/[ \t]+/gu, ' ');
    const notice = /<p role="status">(.*?)<\/p>/u.exec(raw)?.[1] ?? '';
    const amount = (name) => {
        const found = new RegExp(String.raw`<dt>${name}</dt><dd>(-?[\d,]+)`, 'u').exec(raw)?.[1];
        return found === undefined ? undefined : Number(found.replaceAll(',', ''));
    };
    const line = (word) =>
        text
            .split('\n')
            .find((one) => one.includes(word))
            ?.trim() ?? '';
    return { url, status, raw, text, notice, amount, line, has: (word) => text.includes(word) };
}

class Person {
    constructor(base) {
        this.base = base;
        this.at = '/';
        this.cookie = '';
    }
    async #send(to, options = {}) {
        const headers = { cookie: this.cookie, referer: this.base + this.at, ...options.headers };
        const response = await fetch(this.base + to, { ...options, headers, redirect: 'manual' });
        const cookie = response.headers.get('set-cookie');
        if (cookie) this.cookie = cookie.split(';')[0];
        const next = response.headers.get('location');
        if (next) {
            await response.arrayBuffer();
            return this.#send(next);
        }
        const page = pageOf(to, response.status, await response.text());
        if (page.status === 500) throw new Error(`앱이 망가졌다: ${to}`);
        if (page.status === 200) this.at = to;
        return page;
    }
    open(to) {
        return this.#send(to);
    }
    press(to, fields = {}) {
        return this.#send(to, { method: 'POST', body: new URLSearchParams(fields) });
    }
    async enter(id) {
        await this.press('/login', { id });
        return this;
    }

    async fill(books) {
        for (const [id, count] of Object.entries(books)) {
            const { notice } = await this.press(`/cart/${id}`, { count });
            if (notice) throw new Error(`담지 못했다: ${notice}`);
        }
    }
    /** 쿠폰은 이름으로 고른다. */
    async see(choice = {}) {
        const { raw } = await this.open('/checkout');
        const fields = { calc: '1', ...choice };
        for (const name of ['coupon', 'shippingCoupon']) {
            if (choice[name] === undefined) continue;
            const pattern = new RegExp(
                String.raw`<option value="(\d+)"[^>]*>${choice[name]}<`,
                'u'
            );
            fields[name] = pattern.exec(raw)?.[1] ?? '999';
        }
        return this.open(`/checkout?${new URLSearchParams(fields)}`);
    }
    async order(books, choice = {}) {
        await this.fill(books);
        const seen = await this.see(choice);
        if (seen.notice) throw new Error(`주문하지 못했다: ${seen.notice}`);
        const fields = Object.fromEntries(new URL(seen.url, this.base).searchParams);
        const page = await this.press('/checkout', { ...fields, expected: seen.amount('낼 돈') });
        const id = /^\/orders\/(\d+)$/u.exec(page.url)?.[1];
        if (!id) throw new Error(`주문하지 못했다: ${page.notice}`);
        return id;
    }
    /** 취소나 반품. `books`는 책 번호마다의 권수이다. */
    async takeBack(id, kind, books, reason = '') {
        const counts = Object.entries(books).map(([book, count]) => [`count-${book}`, count]);
        await this.open(`/orders/${id}/${kind}`);
        return this.press(`/orders/${id}/${kind}`, { ...Object.fromEntries(counts), reason });
    }
    balance() {
        return this.open('/points').then(({ text }) =>
            Number(/포인트 ([\d,]+)점/u.exec(text)[1].replaceAll(',', ''))
        );
    }
}

/** 책방지기가 자주 하는 일 */
class Keeper extends Person {
    async send(id, parcel = 1) {
        return this.press('/desk/orders/send', { parcel: `${id}-${parcel}` });
    }
    async deliver(id, parcel = 1) {
        await this.send(id, parcel);
        await this.press(`/desk/orders/${id}/${parcel}/arrive`);
    }
    async close(days) {
        for (let rest = days; rest > 0; rest -= 7) {
            const fields = { days: Math.min(rest, 7), checked: 'on' };
            const { notice } = await this.press('/desk/closing', fields);
            if (notice !== '마감했습니다.') throw new Error(`마감하지 못했다: ${notice}`);
        }
    }
    async change(id, { price, stock, onSale = true }) {
        const { raw } = await this.open(`/desk/books/${id}`);
        const now = (name) =>
            new RegExp(String.raw`name="${name}" value="(\d+)"`, 'u').exec(raw)[1];
        const fields = { price: price ?? now('price'), stock: stock ?? now('stock') };
        const sale = onSale ? { onSale: 'on' } : {};
        return this.press(`/desk/books/${id}`, { ...fields, ...sale, seenStock: now('stock') });
    }
    async stock(id) {
        const { raw } = await this.open(`/desk/books/${id}`);
        return Number(/name="stock" value="(\d+)"/u.exec(raw)[1]);
    }
    async returned(id, person, books, reason) {
        await person.takeBack(id, 'return', books, reason);
        return this.press(`/desk/returns/${id}/accept`);
    }
}

/** 앱을 새로 띄워 일을 시키고 끈다. */
export async function withApp(folder, browser, work) {
    port = port === PORTS.to ? PORTS.from : port + 1;
    const base = `http://127.0.0.1:${port}`;
    const environment = { ...process.env, PORT: String(port) };
    delete environment.APP_NOW;
    const server = spawn(process.execPath, ['server/start.mjs'], {
        cwd: folder,
        env: environment,
        stdio: ['ignore', 'pipe', 'inherit'],
    });
    const exited = once(server, 'exit');
    const contexts = [];
    try {
        const early = exited.then(() => {
            throw new Error(`${port}번에 띄우지 못했다`);
        });
        await Promise.race([once(server.stdout, 'data'), early]);
        const enter = (id) => new Person(base).enter(id);
        return await work({
            narae: await enter('narae'),
            eunbyeol: await enter('eunbyeol'),
            hajun: await enter('hajun'),
            boram: await enter('boram'),
            keeper: await new Keeper(base).enter('keeper'),
            /** 진짜 브라우저로 들어간다. */
            async window(name) {
                const context = await browser.newContext({ baseURL: base });
                contexts.push(context);
                const page = await context.newPage();
                page.setDefaultTimeout(5000);
                await page.goto('/login');
                await page.getByRole('button', { name }).click();
                return page;
            },
        });
    } finally {
        for (const context of contexts) await context.close();
        server.kill();
        await exited;
    }
}
