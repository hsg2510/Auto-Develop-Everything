import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createAgent } from '@ade/bootstrap';
import type { AnalysisInput, ModelProviderPort } from '@ade/ports';
import { reportSchema, type Receipt, type ReportView } from '@ade/contracts';

const server = createServer((_request, response) => {
    response.writeHead(200, { 'Content-Type': 'text/html;charset=UTF-8' });
    response.end(`<h1>Welcome</h1>
 <button onclick="document.querySelector('dialog').showModal()">Open settings</button>
 <button onclick="document.querySelector('h1').textContent='Guide'">View help</button>
 <button>Delete</button>
 <dialog aria-label="Preferences"><button onclick="document.querySelector('dialog').close()">Close</button></dialog>
 <input type=password value=secretpassword><h2>tester@example.com</h2>`);
});
let url = '',
    root = '';
beforeAll(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'ade-library-'));
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const addr = server.address();
    if (addr === null || typeof addr === 'string') throw new Error('Expected http listener');
    url = 'http://127.0.0.1:' + String(addr.port);
});
afterAll(async () => {
    server.close();
    await rm(root, { recursive: true, force: true });
});
async function json(receipt: Receipt): Promise<ReportView> {
    const file = receipt.files.find((name) => name.endsWith('feature-map.json'));
    if (file === undefined) throw new Error('Report missing');
    const text = await readFile(file, 'utf8');
    expect(text).not.toMatch(/secretpassword|tester@example.com|unsafe-secret/u);
    const parsed: unknown = JSON.parse(text);
    return reportSchema.parse(parsed);
}
const defaults = { allowLocal: true, profile: 'test', maxActions: 4, ai: true } as const;
it('resolves a model proposal against live controls and reproduces the committed export after restart', async () => {
    const requests: AnalysisInput[] = [];
    const times: number[] = [];
    const model: ModelProviderPort = {
        propose(input) {
            requests.push(input);
            const chosen = input.candidates.find((a) => a.name === 'View help');
            if (!chosen) throw new Error('Missing candidate');
            return Promise.resolve({
                proposals: [
                    {
                        candidateId: chosen.id,
                        name: 'Browse help',
                        category: 'Guide',
                        expectedEffect: 'Open guide',
                        mergeWith: null,
                    },
                ],
                nextActionIds: [chosen.id],
            });
        },
    };
    const agent = createAgent({
        root,
        model,
        onModelTime(ms) {
            times.push(ms);
        },
        observers: [{ onEvent: () => Promise.reject(new Error('offline')) }],
    });
    const receipt = await agent.explore({ url: url + '/?token=unsafe-secret', ...defaults });
    agent.close();
    const view = await json(receipt);
    expect(view.attempts[1]?.actionId).toBe(
        requests[0]?.candidates.find((a) => a.name === 'View help')?.id
    );
    expect(view.features.find((f) => f.name === 'View help')?.levels).toContain('Inferred');
    expect(view.features.every((f) => !f.levels.includes('Verified'))).toBe(true);
    expect(view.diagnostics).toContain('observer-failed');
    expect(times).toHaveLength(1);
    expect(JSON.stringify(requests)).not.toMatch(
        /secretpassword|tester@example.com|unsafe-secret/u
    );
    expect(view.run.aiCalls).toBe(1);
    const restarted = createAgent({ root });
    try {
        const events = restarted.events(receipt.serviceId, receipt.runId);
        expect(events.at(-1)?.kind).toBe('RunFinished');
        expect(events).toHaveLength(receipt.revision);
        const generated = await restarted.report(receipt.serviceId, receipt.runId, ['json']);
        expect(await json(generated)).toEqual(view);
        await expect(restarted.report('different', receipt.runId)).rejects.toThrow();
    } finally {
        restarted.close();
    }
});
it('continues on invalid model output and blocks unknown writes', async () => {
    const propose = vi
        .fn()
        .mockResolvedValue({ proposals: [], nextActionIds: ['not-a-current-id'] });
    const agent = createAgent({ root, model: { propose } });
    try {
        const result = await agent.explore({ url, ...defaults });
        const view = await json(result);
        expect(view.diagnostics).toContain('ai-unavailable-or-invalid');
        expect(view.states.some((s) => s.observation.dialogs.length > 0)).toBe(true);
        expect(view.attempts.every((a) => a.effect !== 'delete')).toBe(true);
        expect(view.run.stopReason).toBe('ActionLimit');
        expect(view.run.used).toBe(4);
        expect(propose).toHaveBeenCalledTimes(1);
    } finally {
        agent.close();
    }
});
it('defaults local data to model-off and closes on cancellation', async () => {
    const propose = vi.fn();
    const agent = createAgent({ root, model: { propose } });
    try {
        const result = await agent.explore({ url, allowLocal: true, maxActions: 2 });
        const view = await json(result);
        expect(view.profile).toBe('deep');
        expect(view.scope.ai).toBe(false);
        expect(view.diagnostics).toContain('ai-disabled');
        const stopped = await agent.explore({ url, allowLocal: true }, AbortSignal.abort());
        expect(stopped.stopReason).toBe('Cancelled');
        expect(propose).not.toHaveBeenCalled();
    } finally {
        agent.close();
    }
});
it('rejects unsafe URL, environment and policy combinations before browsing', async () => {
    const agent = createAgent({ root });
    try {
        for (const request of [
            { url },
            { url, allowLocal: true, isolated: true },
            { url, allowLocal: true, allow: ['create'] as const },
            { url: 'file:///etc/passwd' },
            { url: 'https://user:password@host.test' },
            { url: 'https://site.test/checkout' },
            { url: 'http://169.254.169.254/' },
            { url: 'http://[::1]' },
        ])
            await expect(agent.explore(request)).rejects.toThrow();
    } finally {
        agent.close();
    }
});
