import type { IncomingMessage, ServerResponse } from 'node:http';
import { studioPage } from './studio-pages.js';

/** What a test may read from the design studio or do to it. */
export interface Studio {
    readonly url: string;
    /** Requests that asked the server for a change. The studio offers none. */
    readonly violations: () => readonly string[];
    readonly close: () => Promise<void>;
}
/** Files that the browser may load, by address. */
export type Scripts = Readonly<Record<string, string>>;

const news = [
    { title: '제1전시실 조명 점검을 마쳤습니다.', detail: '전구 두 개를 새로 끼웠습니다.' },
    { title: '원형 홀에 단체 관람객이 들어왔습니다.', detail: '초등학생 24명이 함께 왔습니다.' },
    { title: '수장고 습도가 낮아졌습니다.', detail: '습도 46%에서 가습기를 켰습니다.' },
    { title: '안내대 근무자가 교대했습니다.', detail: '오후 근무자는 다섯 시까지 일합니다.' },
    { title: '출입구 문을 잠시 닫았습니다.', detail: '바람이 강해 10분 동안 닫습니다.' },
    { title: 'ㄱ자 전시실에 새 작품이 도착했습니다.', detail: '운송 상자 세 개를 받았습니다.' },
] as const;
const newsEveryMs = 2000;

export class StudioSite {
    readonly #scripts: Scripts;
    readonly #violations: string[] = [];
    readonly #endings = new Set<() => void>();

    constructor(scripts: Scripts) {
        this.#scripts = scripts;
    }
    violations(): readonly string[] {
        return [...this.#violations];
    }
    answer(req: IncomingMessage, res: ServerResponse): void {
        const method = req.method ?? 'GET';
        const path = (req.url ?? '/').split('?', 1)[0] ?? '/';
        if (method !== 'GET') {
            this.#violations.push(method + ' ' + path);
            res.writeHead(405, { allow: 'GET' }).end();
            return;
        }
        if (path === '/monitor/stream') {
            this.#stream(res);
            return;
        }
        const script = this.#scripts[path];
        if (script !== undefined) {
            res.writeHead(200, { 'content-type': 'text/javascript;charset=utf-8' }).end(script);
            return;
        }
        const html = studioPage(path);
        res.writeHead(html === undefined ? 404 : 200, {
            'content-type': 'text/html;charset=utf-8',
        }).end(html);
    }
    /** Ends every open stream, so that the server can close. */
    end(): void {
        for (const finish of this.#endings) finish();
    }

    #stream(res: ServerResponse): void {
        res.writeHead(200, {
            'content-type': 'text/event-stream;charset=utf-8',
            'cache-control': 'no-store',
        });
        let next = 0;
        const send = () => {
            res.write(`data: ${JSON.stringify(news[next % news.length])}\n\n`);
            next += 1;
        };
        send();
        const timer = setInterval(send, newsEveryMs);
        const finish = () => {
            clearInterval(timer);
            this.#endings.delete(finish);
            res.end();
        };
        this.#endings.add(finish);
        // The visitor left the page.
        res.once('close', finish);
    }
}
