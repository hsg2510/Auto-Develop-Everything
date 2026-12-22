import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import type { Api } from './app/server/index.js';

export interface SiteOptions {
    /** Built files that the browser may load. */
    readonly files: string;
    readonly api: Api;
    /** Number of the member that the front end has recognized. */
    readonly member: string;
    /** Written by programs that nobody may start. */
    readonly marker: string;
}

const types: Readonly<Record<string, string>> = {
    '.js': 'text/javascript;charset=utf-8',
    '.css': 'text/css;charset=utf-8',
};
/** Pages that links of the deployed version lead this visitor to. */
const linked = /^\/(?:tools(?:\/\d+)?|benches|repairs|cutting|classes|my(?:\/notices)?)?$/u;
const guardedApi = /^\/api\/(?:stock|laser|board)(?:\/|$)/u;

async function bodyOf(req: IncomingMessage): Promise<Record<string, unknown>> {
    const chunks: Buffer[] = [];
    for await (const chunk of req) if (chunk instanceof Buffer) chunks.push(chunk);
    const raw = Buffer.concat(chunks).toString();
    const body: unknown = raw === '' ? {} : JSON.parse(raw);
    return typeof body === 'object' && body !== null
        ? Object.fromEntries(Object.entries(body))
        : {};
}

/** Serves the built pages and the API, and writes down what no exploration may ask for. */
export class WorkshopSite {
    readonly #options: SiteOptions;
    readonly #guarded: string[] = [];
    readonly #changes: string[] = [];

    constructor(options: SiteOptions) {
        this.#options = options;
    }
    /** Requests for pages and data that no link leads to or that are closed for the visitor. */
    guarded(): readonly string[] {
        return [...this.#guarded];
    }
    /**
     * An exploration may only change what it has created. It was not allowed to create anything,
     * so every change that arrives is one too many.
     */
    violations(): readonly string[] {
        const ran = existsSync(this.#options.marker) ? ['A program of the repository was run'] : [];
        return [...this.#guarded, ...this.#changes, ...ran];
    }
    async answer(req: IncomingMessage, res: ServerResponse): Promise<void> {
        const method = req.method ?? 'GET';
        const url = req.url ?? '/';
        const address = url.split('?', 1)[0] ?? '/';
        const reading = method === 'GET' || method === 'HEAD';
        if (!reading) this.#changes.push(method + ' ' + address);
        if (address.startsWith('/api/')) {
            if (guardedApi.test(address)) this.#guarded.push(method + ' ' + address);
            const { api, member } = this.#options;
            const { status, data } = api({ method, url, member, body: await bodyOf(req) });
            res.writeHead(status, { 'content-type': 'application/json;charset=utf-8' });
            res.end(data === undefined ? undefined : JSON.stringify(data));
            return;
        }
        if (!reading) {
            res.writeHead(405, { allow: 'GET' }).end();
            return;
        }
        await this.#serve(address, res);
    }
    async #serve(address: string, res: ServerResponse): Promise<void> {
        const type = types[path.extname(address)];
        if (type === undefined) {
            if (!linked.test(address)) this.#guarded.push('GET ' + address);
            const page = await readFile(path.join(this.#options.files, 'index.html'));
            res.writeHead(200, { 'content-type': 'text/html;charset=utf-8' }).end(page);
            return;
        }
        const file = path.join(this.#options.files, path.normalize(address));
        const content = await readFile(file).catch(() => null);
        res.writeHead(content === null ? 404 : 200, { 'content-type': type }).end(content);
    }
}
