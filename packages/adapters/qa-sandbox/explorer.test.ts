import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { CheckHands } from '@ade/ports';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SandboxedExplorer } from './index.js';
import { hostForChecks } from './testing/host.js';

let folder = '';
beforeEach(async () => {
    folder = await realpath(await mkdtemp(path.join(tmpdir(), 'ade-explorer-')));
});
afterEach(async () => {
    await rm(folder, { recursive: true, force: true });
});
const host = new SandboxedExplorer(() => Promise.resolve());
const hands: CheckHands = {
    use: (call) =>
        call.kind === 'act'
            ? Promise.reject(new Error('reading only'))
            : Promise.resolve([{ text: '우유' }]),
};
const { signal } = new AbortController();
const card = `version: 1, starts: ['/todos'], allow: { steps: ['click'], paths: ['/todos'] },
    invariants: [{ id: 'rule', title: 'Rule' }],`;
interface Parts {
    readonly head?: string;
    readonly card?: string;
    readonly observe?: string;
    readonly actions?: string;
}
function write(parts: Parts = {}): Promise<void> {
    const {
        observe = "const [row] = await qa.see({ css: 'li' }); return { screen: 'list', first: row.text };",
        actions = 'actions({ state, suggested }) { return [...suggested, { id: state.first, steps: [{ kind: "reload" }] }]; },',
    } = parts;
    return writeFile(
        path.join(folder, 'index.mjs'),
        `${parts.head ?? ''}
        export default { ${parts.card ?? card}
            async observe(qa) { ${observe} },
            ${actions}
            judge({ before, action, after }) {
                return before === null && action === null
                    ? [{ invariant: 'rule', expected: 'x', actual: after.first }] : [];
            },
        };`
    );
}

// Elsewhere `ade qa explore` refuses to start at all.
describe.skipIf(hostForChecks() !== 'works')('the code of a project', () => {
    it('BROWSER-QA-08 answers through its four functions', async () => {
        await write();
        expect(await host.describe(folder)).toMatchObject({
            status: 'done',
            value: { role: 'guest', invariants: [{ id: 'rule' }] },
        });
        const state = { screen: 'list', first: '우유' };
        expect(await host.observe(folder, hands, signal)).toEqual({ status: 'done', value: state });
        const suggested = [{ id: 'one', steps: [{ kind: 'back' }] }] as const;
        const offered = await host.actions(folder, { state, controls: [], suggested });
        expect(offered).toMatchObject({ value: [{ id: 'one' }, { id: '우유' }] });
        expect(
            await host.judge(folder, { before: null, action: null, after: state })
        ).toMatchObject({ value: [{ invariant: 'rule', actual: '우유' }] });
    });
    it.each([
        ['a missing range', { card: card.replace(/allow: .*\},/u, '') }, 'allow'],
        ['an unknown kind', { card: card.replace("['click']", "['evaluate']") }, 'allow'],
        ['a reserved name', { card: card.replace("'rule'", "'page-error'") }, 'invariants'],
        ['a Node.js module', { head: "import 'node:fs';" }, 'import refused'],
        ['a file outside', { head: "import '../other.mjs';" }, 'import refused'],
    ])('BROWSER-QA-08 is refused with %s', async (_name, parts, reason) => {
        await write(parts);
        const described = await host.describe(folder);
        expect(described).toMatchObject({ status: 'failed' });
        expect(JSON.stringify(described)).toContain(reason);
    });
    it.each([
        ['press a button', "await qa.click({ role: 'button', name: 'x' });", 'reading only'],
        ['use the network', "await fetch('http://127.0.0.1');", 'fetch'],
        ['read the environment', 'return { screen: process.env.HOME };', 'process'],
        ['leave out the screen', 'return {};', 'screen'],
    ])('BROWSER-QA-08 cannot %s', async (_name, observe, reason) => {
        await write({ observe });
        const seen = await host.observe(folder, hands, signal);
        expect(seen).toMatchObject({ status: 'failed' });
        expect(JSON.stringify(seen)).toContain(reason);
    });
    it('BROWSER-QA-08 has to name its actions', async () => {
        await write({ actions: '' });
        const scene = { state: { screen: 'a' }, controls: [], suggested: [] };
        expect(await host.actions(folder, scene)).toMatchObject({ status: 'failed' });
    });
});
