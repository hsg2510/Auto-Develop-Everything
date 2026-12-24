// QA할 앱을 띄우고, 요청이 오면 처음 상태로 다시 띄운다. 코드의 위치는 QA agent에게 알리지 않는다.
// node supervise.mjs <목록.json>     목록: [{ app, port }]    제어 포트는 port + 1000이다.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { setTimeout as wait } from 'node:timers/promises';

const allowed = /^(?:APP_NOW|TZ|WORKSHOP_FLAGS)$/u;
async function start(app, port, extra = {}) {
    const child = spawn('node', ['server/start.mjs'], {
        cwd: app,
        env: { ...process.env, ...extra, PORT: String(port) },
        stdio: 'ignore',
    });
    for (let turn = 0; turn < 50; turn += 1) {
        try {
            await fetch(`http://127.0.0.1:${port}/`, { redirect: 'manual' });
            return child;
        } catch {
            await wait(100);
        }
    }
    throw new Error(`뜨지 않는다: ${app}`);
}
const running = new Map();
for (const { app, port } of JSON.parse(readFileSync(process.argv[2], 'utf8'))) {
    running.set(port, await start(app, port));
    createServer(async (request, response) => {
        const url = new URL(request.url, 'http://localhost');
        if (request.method !== 'POST' || url.pathname !== '/restart') {
            response.writeHead(404).end();
            return;
        }
        const extra = Object.fromEntries(
            [...url.searchParams].filter(([name]) => allowed.test(name))
        );
        const old = running.get(port);
        if (old.exitCode === null) {
            old.kill();
            await once(old, 'exit');
        }
        try {
            running.set(port, await start(app, port, extra));
            response.end('다시 띄웠습니다\n');
        } catch {
            running.set(port, await start(app, port));
            response.writeHead(400).end('띄우지 못해 처음 설정으로 되돌렸습니다\n');
        }
    }).listen(port + 1000, '127.0.0.1');
}
const stop = () => {
    for (const child of running.values()) child.kill();
    process.exit(0);
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
console.log(`${running.size}개를 띄웠다`);
