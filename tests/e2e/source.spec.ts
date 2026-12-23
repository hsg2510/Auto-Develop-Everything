import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect, test } from '@playwright/test';
import { reportSchema } from '@ade/contracts';
import { watch } from './support/watch.js';

const entry = fileURLToPath(new URL('../../apps/cli/dist/index.js', import.meta.url));
const booking = `<h1>New booking</h1><a href="/">Back</a>
<form aria-label="New booking"><label>Length <select id="size"><option value="s">Short</option><option value="l">Long</option></select></label>
<label>Boat <input id="boat" maxlength="30"></label>
<label><input type="checkbox" id="rules"> I read the rules</label></form>
<button id="quote" type="button" disabled>Show the price</button><p id="price"></p>
<script>const check=()=>{quote.disabled=!(size.value==='l'&&rules.checked)};
for(const e of [size,rules])e.addEventListener('change',check);
quote.addEventListener('click',()=>{price.textContent='The price is 40'})</script>`;
const pages: Readonly<Record<string, string>> = {
    '/': '<h1>Harbour desk</h1><nav><a href="/booking">Booking</a></nav>',
    '/booking': booking,
};
/** The same desk as its developers would write it. One limit and one page are different. */
const project: Readonly<Record<string, string>> = {
    'package.json': '{ "name": "harbour-desk" }',
    'src/main.tsx': `import { createRoot } from 'react-dom/client';
import { App } from './app';
createRoot(document.body).render(<App />);`,
    'src/app.tsx': `import { Routes, Route } from 'react-router';
import { Booking } from './booking';
const Desk = () => <><h1>Harbour desk</h1><nav><a href="/booking">Booking</a></nav></>;
const Ledger = () => <button>Close the year</button>;
export const App = () => (
    <Routes>
        <Route path="/" element={<Desk />} />
        <Route path="/booking" element={<Booking />} />
        <Route path="/ledger" element={<Ledger />} />
    </Routes>
);`,
    'src/booking.tsx': `import { useState } from 'react';
export function Booking() {
    const [size, setSize] = useState('s');
    const [boat, setBoat] = useState('');
    const [read, setRead] = useState(false);
    const [price, setPrice] = useState('');
    return <>
        <h1>New booking</h1><a href="/">Back</a>
        <form aria-label="New booking">
            <label>Length <select value={size} onChange={(event) => setSize(event.target.value)}>
                <option value="s">Short</option><option value="l">Long</option>
            </select></label>
            <label>Boat <input maxLength={20} value={boat} onChange={(event) => setBoat(event.target.value)} /></label>
            <label><input type="checkbox" checked={read} onChange={() => setRead(!read)} /> I read the rules</label>
        </form>
        <button type="button" disabled={size !== 'l' || !read} onClick={() => setPrice('The price is 40')}>Show the price</button>
        <p>{price}</p>
    </>;
}`,
};
class Harbour {
    readonly visited: string[] = [];
    readonly #server = createServer((request, response) => {
        const address = request.url ?? '';
        this.visited.push(address);
        const body = pages[address];
        response.writeHead(body === undefined ? 404 : 200, { 'content-type': 'text/html' });
        response.end('<!doctype html><html lang="en">' + (body ?? ''));
    });
    private constructor(readonly root: string) {}
    static async open(): Promise<Harbour> {
        const harbour = new Harbour(await mkdtemp(path.join(tmpdir(), 'ade-harbour-')));
        for (const [name, text] of Object.entries(project)) {
            const file = path.join(harbour.folder, name);
            await mkdir(path.dirname(file), { recursive: true });
            await writeFile(file, text);
        }
        await new Promise<void>((resolve) => harbour.#server.listen(0, '127.0.0.1', resolve));
        return harbour;
    }
    get folder(): string {
        return path.join(this.root, 'project');
    }
    get url(): string {
        const { port } = this.#server.address() as AddressInfo;
        return 'http://127.0.0.1:' + String(port) + '/';
    }
    launch(...args: readonly string[]) {
        const all = [entry, '--data-dir', path.join(this.root, 'data'), ...args];
        return spawn(process.execPath, all, { stdio: ['ignore', 'pipe', 'inherit'] });
    }
    async [Symbol.asyncDispose](): Promise<void> {
        this.#server.close();
        this.#server.closeAllConnections();
        await rm(this.root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
}

test('the code of a service explains, suggests and is contradicted, but proves nothing', async ({
    page,
}) => {
    await using harbour = await Harbour.open();
    const problems = watch(page);
    const child = harbour.launch(
        'explore',
        harbour.url,
        '--allow-local',
        '--no-ai',
        '--no-login',
        '--environment=sandbox',
        '--isolated',
        '--allow=input,unknown,update',
        '--max-actions=120',
        '--source',
        harbour.folder
    );
    let output = '';
    child.stdout.setEncoding('utf8').on('data', (part: string) => (output += part));
    expect(await new Promise((resolve) => child.once('close', resolve))).toBe(0);
    const { files, runId } = JSON.parse(output) as { files: string[]; runId: string };
    const file = (name: string) => files.find((item) => item.endsWith(name)) ?? '';
    const text = await readFile(file('feature-map.json'), 'utf8');
    const { source, features } = reportSchema.parse(JSON.parse(text));
    if (!source) throw new Error('No source');

    const named = (id: string | null) => features.find((feature) => feature.id === id)?.name;
    const places = new Map(source.catalog.facts.map((fact) => [fact.id, fact.place]));
    const linked = source.links.map(({ featureId, factId }) => {
        const place = places.get(factId);
        return [named(featureId), place?.file, place?.line].join(' ');
    });
    expect(linked).toContain('Show the price src/booking.tsx 16');
    expect(linked).toContain('Booking src/app.tsx 3');
    expect(source.premises).toMatchObject([{ name: 'Show the price', status: 'Supported' }]);
    expect(source.conflicts).toMatchObject([
        { kind: 'rule', source: 'maxlength=20', observed: 'maxlength=30' },
    ]);
    // Nothing links to the ledger, so it is named and stays closed.
    expect(source.candidates.map(({ reason }) => reason)).toEqual(['hidden', 'hidden']);
    expect(features.map(({ name }) => name)).not.toContain('Close the year');
    expect(harbour.visited).not.toContain('/ledger');
    expect(text).not.toContain(harbour.folder);

    await page.goto(pathToFileURL(file('index.html')).href);
    await page.locator('[data-tab=records]').click();
    await page.locator('[data-tab=source]').click();
    await expect(page.locator('article')).toContainText('src/booking.tsx:16 · Booking');

    const server = harbour.launch('serve');
    const line = await new Promise<string>((resolve) =>
        server.stdout.setEncoding('utf8').once('data', resolve)
    );
    const { url } = JSON.parse(line) as { url: string };
    try {
        await page.goto(url);
        await page.locator(`a[href="#/runs/${runId}"]`).first().click();
        await page.getByRole('button', { name: '소스', exact: true }).click();
        await expect(page.getByText('src/booking.tsx:16 · Booking').first()).toBeVisible();
        await page.getByRole('button', { name: '코드에만 있는 후보' }).click();
        await expect(page.getByText('링크가 없는 화면 · 열지 않음').first()).toBeVisible();
    } finally {
        server.kill('SIGINT');
        await new Promise((resolve) => server.once('close', resolve));
    }
    expect(problems).toEqual([]);
});
