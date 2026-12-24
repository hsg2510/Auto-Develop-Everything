import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { createApi } from './api/index.mjs';

const flags = (process.env.WORKSHOP_FLAGS ?? '').split(',').filter(Boolean);
const member = process.env.WORKSHOP_MEMBER ?? 'M-014';
const port = Number(process.env.PORT ?? 4350);
const files = path.join(import.meta.dirname, 'public');
const types = { '.js': 'text/javascript', '.css': 'text/css' };
const api = createApi({ flags });

createServer(async (request, response) => {
    const { pathname } = new URL(request.url, 'http://localhost');
    try {
        if (pathname.startsWith('/api/')) {
            const chunks = [];
            for await (const chunk of request) chunks.push(chunk);
            const raw = Buffer.concat(chunks).toString();
            const { status, data } = api({ method: request.method, url: request.url, member, body: raw === '' ? {} : JSON.parse(raw) });
            response.writeHead(status, { 'content-type': 'application/json;charset=utf-8' });
            response.end(data === undefined ? '' : JSON.stringify(data));
            return;
        }
        const type = types[path.extname(pathname)];
        const file = path.join(files, type ? path.normalize(pathname) : 'index.html');
        response.writeHead(200, { 'content-type': `${type ?? 'text/html'};charset=utf-8` }).end(await readFile(file));
    } catch (error) {
        console.error(error);
        response.writeHead(500).end();
    }
}).listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}`));
