import { readFile, readdir } from 'node:fs/promises';
import type { ServerResponse } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const types = new Map([
    ['.html', 'text/html; charset=utf-8'],
    ['.js', 'text/javascript; charset=utf-8'],
    ['.css', 'text/css; charset=utf-8'],
    ['.svg', 'image/svg+xml'],
]);
const policy = [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    // Pictures arrive through the authorized interface and are shown from memory.
    'img-src blob: data:',
    "connect-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
].join('; ');
interface Page {
    readonly type: string;
    readonly data: Buffer;
}

/** The built web page, read once. A request can only name a file that was found then. */
export class Pages {
    private constructor(private readonly files: ReadonlyMap<string, Page>) {}
    static async load(): Promise<Pages> {
        const root = path.dirname(fileURLToPath(import.meta.resolve('@ade/web/app/index.html')));
        const files = new Map<string, Page>();
        const names = await readdir(root, { recursive: true }).catch(() => []);
        for (const name of names) {
            const type = types.get(path.extname(name));
            if (type === undefined) continue;
            const data = await readFile(path.join(root, name));
            files.set('/' + name.split(path.sep).join('/'), { type, data });
        }
        // Found at the start, so that nobody opens an address that shows nothing.
        if (!files.has('/index.html')) throw new Error('Web page is not built');
        return new Pages(files);
    }
    send(pathname: string, response: ServerResponse): boolean {
        const file = this.files.get(pathname === '/' ? '/index.html' : pathname);
        if (!file) return false;
        response.writeHead(200, {
            'Content-Type': file.type,
            'Content-Security-Policy': policy,
            'Cache-Control': 'no-store',
        });
        response.end(file.data);
        return true;
    }
}
