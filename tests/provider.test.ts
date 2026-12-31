import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAgent, createQaAgent } from '@ade/bootstrap';
import {
    problemSchema,
    qaRequestSchema,
    type ExploreRequest,
    type ModelSource,
    type Provider,
} from '@ade/contracts';
import type { ModelProviderPort } from '@ade/ports';
import { hostForProviders } from '../packages/adapters/qa-sandbox/testing/host.js';
import { defaults, Lab, type ProcessOptions } from './support/lab.js';

const cli = path.resolve('apps/cli/dist/index.js');
const setup = { claude: 'claude setup-token', codex: 'codex login' } as const;
const codes = { claude: 'CLAUDE_TOKEN_REQUIRED', codex: 'CODEX_LOGIN_REQUIRED' } as const;
const server = createServer((_request, response) => {
    response.writeHead(200, { 'Content-Type': 'text/html;charset=UTF-8' });
    response.end('<h1>Welcome</h1><button>View help</button>');
});
let url = '';
let folder = '';
/** Neither provider is signed in, whatever the computer of the developer has. */
let env: NodeJS.ProcessEnv = {};
beforeAll(async () => {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('Expected a port');
    url = 'http://127.0.0.1:' + String(address.port);
});
afterAll(() => {
    server.close();
});
beforeEach(async () => {
    folder = await mkdtemp(path.join(tmpdir(), 'ade-provider-'));
    env = { ...process.env, CODEX_HOME: folder, CLAUDE_CODE_OAUTH_TOKEN: '' };
    delete env['ADE_AI_PROVIDER'];
    vi.stubEnv('CODEX_HOME', folder);
    vi.stubEnv('CLAUDE_CODE_OAUTH_TOKEN', '');
    // An agent of this process would read the token files of the repository.
    const cwd = vi.spyOn(process, 'cwd').mockReturnValue(folder);
    return async () => {
        cwd.mockRestore();
        vi.unstubAllEnvs();
        await rm(folder, { recursive: true, force: true });
    };
});
function ade(...args: string[]) {
    return spawnSync(process.execPath, [cli, ...args], { cwd: folder, env, encoding: 'utf8' });
}
const document = `---
id: HELP-PAGE
title: 도움말 보기
status: ready
route: /
roles: [guest]
code: [docs/specs]
---

# 도움말 보기

## 목적

손님이 이용 방법을 읽는다.

## 인수 조건

### HELP-PAGE-01 첫 화면에 도움말 버튼이 있다

- 검증: e2e
- 조작: 첫 화면을 연다.
- 기대: ‘View help’ 버튼이 보인다.
`;
async function project(): Promise<void> {
    await mkdir(path.join(folder, 'docs/specs'), { recursive: true });
    await writeFile(path.join(folder, 'docs/specs/help.md'), document);
}
const explore = ['--allow-local', '--ai', '--max-actions', '1'];

// Only where the providers can be isolated a login is worth asking for.
const usable = hostForProviders() === 'works';
describe.skipIf(!usable)('without any login', () => {
    it.each<[string[], Provider]>([
        [[], 'claude'],
        [['--provider', 'claude'], 'claude'],
        [['--provider', 'codex'], 'codex'],
    ])(
        'AI-PROVIDER-01 AI-PROVIDER-06 explore and qa run %j stop before they begin',
        async (option, provider) => {
            await project();
            for (const command of [
                ['explore', url, ...explore],
                ['qa', 'run', url, '--ai'],
            ]) {
                const { status, stdout, stderr } = ade(...command, ...option);
                expect([status, stdout]).toEqual([1, '']);
                expect(stderr).toContain(setup[provider]);
                expect(stderr.includes('.env.local')).toBe(provider === 'claude');
            }
            expect(JSON.parse(ade('runs').stdout)).toEqual([]);
        }
    );
    it.each<[string[], Provider]>([
        [[], 'claude'],
        [['--provider', 'claude'], 'claude'],
        [['--provider', 'codex'], 'codex'],
    ])(
        'AI-PROVIDER-01 AI-PROVIDER-13 the page of serve %j says what to do',
        async (option, name) => {
            const child = spawn(process.execPath, [cli, 'serve', ...option], { cwd: folder, env });
            try {
                const [line] = (await once(createInterface(child.stdout), 'line')) as [string];
                const entry = new URL((JSON.parse(line) as { url: string }).url);
                const response = await fetch(entry.origin + '/v1/runs', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        Authorization: 'Bearer ' + entry.hash.replace('#token=', ''),
                    },
                    body: JSON.stringify({ url, allowLocal: true, ai: true, maxActions: 1 }),
                });
                expect(response.status).toBe(409);
                const { message } = problemSchema.parse(await response.json());
                expect(message).toContain(setup[name]);
            } finally {
                child.kill('SIGINT');
                await once(child, 'exit');
            }
        }
    );
    it.each<[ModelSource | undefined, Provider]>([
        ['claude', 'claude'],
        ['codex', 'codex'],
        [undefined, 'codex'],
    ])(
        'AI-PROVIDER-08 AI-PROVIDER-09 a stopped run of %s asks for its own login',
        async (recorded, expected) => {
            await using lab = await Lab.create();
            const runId = await paused(lab, { provider: recorded });
            const agent = createAgent({ root: lab.root });
            try {
                const before = agent.requests(runId);
                expect(before.status).toBe('Paused');
                await expect(agent.resume({ runId })).rejects.toThrow(codes[expected]);
                expect(agent.requests(runId)).toEqual(before);
                // Whoever only wants to end the run need not sign in.
                const model = { ready: refuse, propose: refuse };
                const cancelled = await lab.process({ model }).stop(runId, 'cancel');
                expect(cancelled.status).toBe('Finished');
            } finally {
                agent.close();
            }
        }
    );
});
// The profile of the other tests allows a single model call, which would already be used up.
const asking = { ai: true, profile: 'quick' } as const;
/** Starts a run that may ask a model and pauses it from another process. */
async function paused(
    lab: Lab,
    options: ProcessOptions,
    request: Partial<ExploreRequest> = {}
): Promise<string> {
    lab.site.latencyMs = 20;
    const { ref, done } = await lab
        .process(options)
        .agent.launch({ ...defaults, ...asking, ...request });
    await lab.process().stop(ref.runId, 'pause');
    await done;
    return ref.runId;
}

it('AI-PROVIDER-01 refuses an unknown provider', () => {
    for (const command of [['explore', url], ['qa', 'run', url], ['serve']]) {
        const { status, stdout, stderr } = ade(...command, '--provider', 'gemini');
        expect([status, stdout]).toEqual([1, '']);
        expect(stderr).toContain('Allowed choices are claude, codex');
    }
});
it('AI-PROVIDER-07 needs no login if nothing asks a model', async () => {
    await project();
    for (const command of [
        ['explore', url, '--allow-local', '--no-ai', '--max-actions', '1'],
        ['explore', url, ...explore, '--max-ai', '0'],
        ['qa', 'run', url],
        ['qa', 'check'],
    ]) {
        const { stdout, stderr } = ade(...command);
        expect(stdout, stderr).toMatch(/^\{/u);
        expect(stderr).not.toMatch(/setup-token|codex login/u);
    }
});
it('AI-PROVIDER-08 asks the recorded provider again', async () => {
    await using lab = await Lab.create();
    const asked: (ModelSource | undefined)[] = [];
    const models = {
        preferred: 'codex' as const,
        open: (provider: ModelSource | undefined): ModelProviderPort => ({
            propose: () => {
                asked.push(provider);
                return Promise.resolve({ proposals: [], nextActionIds: [] });
            },
        }),
    };
    const runId = await paused(lab, { models });
    const second = lab.process({ models: { ...models, preferred: 'claude' } });
    expect(second.view({ serviceId: defaults.serviceId ?? '', runId }).scope.provider).toBe(
        'codex'
    );
    asked.length = 0;
    await second.resume({ runId });
    expect(new Set(asked)).toEqual(new Set(['codex']));
});
function refuse(): Promise<never> {
    return Promise.reject(new Error('Refused'));
}
it('AI-PROVIDER-08 asks nobody else about a run with a model of its own', async () => {
    await using lab = await Lab.create();
    const runId = await paused(lab, { provider: 'custom' });
    const agent = createAgent({ root: lab.root, provider: 'codex' });
    try {
        await expect(agent.resume({ runId })).rejects.toThrow(/^MODEL_REQUIRED$/u);
    } finally {
        agent.close();
    }
});
const signedOut = { model: { ready: refuse, propose: refuse } };
it('AI-PROVIDER-07 resumes without a login once all model calls are used', async () => {
    await using lab = await Lab.create();
    const runId = await paused(lab, {}, { maxAi: 1 });
    const { limits, aiCalls } = lab.process().view({ serviceId: 'shop', runId }).run;
    expect([aiCalls, limits.maxAi]).toEqual([1, 1]);
    const receipt = await lab.process(signedOut).resume({ runId });
    expect(receipt.runId).toBe(runId);
});
it('AI-PROVIDER-07 checks no login if QA has nothing left to do', async () => {
    await project();
    await writeFile(
        path.join(folder, 'help.spec.ts'),
        "import { test } from '@playwright/test';\ntest('HELP-PAGE-01 shows help', () => {});\n"
    );
    const { stdout, stderr } = ade('qa', 'run', url, '--ai');
    expect(JSON.parse(stdout), stderr).toMatchObject({ ready: true });
});
it('AI-PROVIDER-09 checks the login before a request opens a page', async () => {
    await using lab = await Lab.create();
    lab.site.archive = 'pending';
    const login = { role: 'member', account: 'primary', policy: 'never' } as const;
    const { runId } = await lab.process().explore({ ...asking, login });
    const before = lab.process().requests(runId);
    const [request] = before.requests;
    if (!request) throw new Error('Expected a request');
    await expect(lab.process(signedOut).resolve(request.id, 'recheck')).rejects.toThrow('Refused');
    expect(lab.process().requests(runId)).toEqual(before);
    const deferred = await lab.process(signedOut).resolve(request.id, 'defer');
    expect(deferred.requests).toMatchObject([{ id: request.id, status: 'Deferred' }]);
});
it('AI-PROVIDER-12 leaves a model of the program alone', async () => {
    const propose = vi.fn(() => Promise.resolve({ proposals: [], nextActionIds: [] }));
    const agent = createAgent({ root: folder, provider: 'codex', model: { propose } });
    try {
        const request = { url, allowLocal: true, ai: true, maxActions: 4 };
        const { serviceId, runId } = await agent.explore(request);
        expect(propose).toHaveBeenCalled();
        const view = await agent.view(serviceId, runId);
        expect(view.scope.provider).toBe('custom');
    } finally {
        agent.close();
    }
    await project();
    const next = vi.fn(refuse);
    const qa = createQaAgent({ root: folder, advisor: { next, review: refuse } });
    try {
        await qa.run.execute(qaRequestSchema.parse({ url, project: folder, ai: true }));
        expect(next).toHaveBeenCalled();
    } finally {
        await qa.close();
    }
});

it('AI-PROVIDER-15 validates environment choices only in commands with a provider', async () => {
    await project();
    env['ADE_AI_PROVIDER'] = 'invalid';
    for (const command of [
        ['explore', url],
        ['qa', 'run', url, '--ai'],
    ]) {
        const result = ade(...command);
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('ADE_AI_PROVIDER');
        expect(result.stderr).toContain('Allowed choices are claude, codex');
    }
    expect(ade('qa', 'check').stdout).toMatch(/^\{/u);
});

it.skipIf(!usable)(
    'AI-PROVIDER-15 explicit CLI choice overrides even an invalid environment value',
    async () => {
        await project();
        for (const command of [
            ['explore', url, ...explore],
            ['qa', 'run', url, '--ai'],
        ]) {
            env['ADE_AI_PROVIDER'] = 'codex';
            expect(ade(...command).stderr).toContain(setup.codex);
            env['ADE_AI_PROVIDER'] = 'invalid';
            expect(ade(...command, '--provider', 'claude').stderr).toContain(setup.claude);
        }
    }
);

const blocked = process.platform === 'linux' && !usable;
it.skipIf(!blocked)('AI-PROVIDER-18 starts no run on a Linux that cannot isolate', async () => {
    await project();
    for (const command of [
        ['explore', url, ...explore],
        ['qa', 'run', url, '--ai'],
    ]) {
        const { status, stdout, stderr } = ade(...command);
        expect([status, stdout]).toEqual([1, '']);
        expect(stderr).toContain('/usr/bin/bwrap');
        expect(stderr).not.toContain(setup.claude);
    }
    expect(JSON.parse(ade('runs').stdout)).toEqual([]);
});
it.skipIf(blocked)(
    'AI-PROVIDER-16 an unavailable AI leaves the skipped report but exits unsuccessfully',
    async () => {
        await project();
        const noAI = ade('qa', 'run', url);
        expect(noAI.status, noAI.stderr).toBe(0);
        expect(JSON.parse(noAI.stdout)).toMatchObject({ results: { skipped: 1 } });
        // The CLI cannot be found. Never send a request or use the developer's own login.
        env['PATH'] = folder;
        env['CLAUDE_CODE_OAUTH_TOKEN'] = 'fake-for-offline-test';
        const child = spawn(process.execPath, [cli, 'qa', 'run', url, '--ai'], {
            cwd: folder,
            env,
        });
        let output = '';
        let diagnostics = '';
        child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
            output += chunk;
        });
        child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
            diagnostics += chunk;
        });
        await once(child, 'close');
        const summary: unknown = JSON.parse(output);
        expect(summary).toMatchObject({ results: { skipped: 1 } });
        expect(summary).toHaveProperty('files.length', 2);
        expect(child.exitCode, diagnostics).toBe(1);
    }
);
