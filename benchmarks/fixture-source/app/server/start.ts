import { createServer } from 'node:http';
import { createApi } from './index.js';

const flags = (process.env['WORKSHOP_FLAGS'] ?? '').split(',').filter((flag) => flag !== '');
const api = createApi({ flags });

createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
        const raw = Buffer.concat(chunks).toString();
        const reply = api({
            method: request.method ?? 'GET',
            url: request.url ?? '/',
            body: raw === '' ? {} : (JSON.parse(raw) as Record<string, unknown>),
            member: String(request.headers['x-member'] ?? ''),
        });
        response.writeHead(reply.status, { 'content-type': 'application/json' });
        response.end(reply.data === undefined ? '' : JSON.stringify(reply.data));
    });
}).listen(5181, '127.0.0.1');
