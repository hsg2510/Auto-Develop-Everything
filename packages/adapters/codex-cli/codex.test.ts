import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CodexStructured } from './index.js';
import { CodexCli, flags } from './process.js';
import * as sandbox from './sandbox.js';

const question = {
    input: 'secret',
    schema: { type: 'object' },
    effort: 'low',
    timeoutMs: 5000,
} as const;
const wanted = { nextActionIds: ['c1'] };
function event(text: string, type = 'agent_message'): string {
    return JSON.stringify({ type: 'item.completed', item: { type, text } }) + '\n';
}
const answer = event(JSON.stringify(wanted));
const done = JSON.stringify({ type: 'turn.completed' });
function identity(value: unknown): unknown {
    return value;
}
/** Runs a harmless program in the place of the CLI. */
function pretend(script: string) {
    return vi.spyOn(sandbox, 'isolated').mockImplementation((run) =>
        run({
            cwd: process.cwd(),
            program: process.execPath,
            args: ['-e', script, '--'],
            env: {},
        })
    );
}
function parse(stdout: string): Promise<unknown> {
    pretend('process.stdout.write(' + JSON.stringify(stdout) + ')');
    return new CodexCli().ask(question, identity);
}
// The tests must not depend on the login of whoever runs them.
let home = '';
beforeEach(async () => {
    home = await mkdtemp(path.join(tmpdir(), 'ade-codex-test-'));
    await writeFile(path.join(home, 'auth.json'), '{"OPENAI_API_KEY":"key"}');
    vi.stubEnv('CODEX_HOME', home);
    // The pretended CLI needs no isolation, so these tests run without bwrap as well.
    vi.spyOn(process, 'platform', 'get').mockReturnValue('darwin');
});
afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await rm(home, { recursive: true, force: true });
});

it('parses the final Codex message only after a successful turn', async () => {
    const events = event('progress', 'reasoning') + event('working') + answer + done;
    await expect(parse(events)).resolves.toEqual(wanted);
    const file = path.join(home, 'auth.json');
    expect(sandbox.isolated).toHaveBeenCalledWith(expect.any(Function), question.schema, file);
});
it.each([
    answer,
    answer + JSON.stringify({ type: 'turn.failed' }),
    answer + done + '\n' + answer,
    answer + event('}') + done,
    'broken',
    event('secret data') + done,
    event(JSON.stringify('x'.repeat(65_537))) + done,
    event('ignored', 'command_execution') + answer + done,
])('rejects invalid, oversized, tool-invoking and incomplete streams %#', async (stream) => {
    await expect(parse(stream)).rejects.toThrow(/^CODEX_MALFORMED_RESPONSE$/u);
});
// Event shapes as printed by codex-cli 0.175.0.
const retry = '{"type":"error","message":"Reconnecting... 2/5 (stream disconnected)"}\n';
it('keeps an answer that arrived after a reconnect, but no other error', async () => {
    await expect(parse(retry + answer + done)).resolves.toEqual(wanted);
    const failed = '{"type":"error","message":"stream disconnected"}\n';
    const notice = '{"type":"item.completed","item":{"type":"error","message":"disabled"}}\n';
    for (const stream of [failed + answer + done, notice + answer + done, retry, answer + retry])
        await expect(parse(stream)).rejects.toThrow(/^CODEX_MALFORMED_RESPONSE$/u);
});
function problem(message: string): string {
    return JSON.stringify({ type: 'item.completed', item: { type: 'error', message } }) + '\n';
}
it('AI-PROVIDER-20 ignores that Codex misses bwrap inside of the isolation', async () => {
    const missing = 'Codex could not find bubblewrap on PATH. Install bubblewrap with your OS';
    await expect(parse(problem(missing) + answer + done)).resolves.toEqual(wanted);
    const others = [
        'disabled',
        'Error: ' + missing,
        'Codex could not find bubblewrap on PATHS',
        'Codex could not find system bubblewrap on PATH.',
        'Codex could not find bubblewrap in the package.',
    ];
    for (const message of others)
        await expect(parse(problem(message) + answer + done)).rejects.toThrow(
            /^CODEX_MALFORMED_RESPONSE$/u
        );
});
it('passes the effort and the switches that disable its tools, but not the question', async () => {
    const args = flags('low');
    expect(args[args.indexOf('shell_tool') - 1]).toBe('--disable');
    expect(args).toContain('--ignore-user-config');
    expect(args).toContain('--output-schema');
    expect(args).toContain('model_reasoning_effort=low');
    expect(args.at(-1)).toBe('-');
    expect(flags('medium')).toHaveLength(args.length);
    // The program answers only if it was started with the higher effort.
    const effort = "if(!process.argv.includes('model_reasoning_effort=medium'))process.exit(1);";
    pretend(effort + 'console.log(' + JSON.stringify(answer + done) + ')');
    const harder = { ...question, effort: 'medium' } as const;
    await expect(new CodexCli().ask(harder, identity)).resolves.toEqual(wanted);
});
it('reports a timeout, a cancellation and a failing CLI by a bare code', async () => {
    const cli = new CodexCli();
    pretend('setTimeout(()=>{},10000)');
    const short = { ...question, timeoutMs: 10 };
    await expect(cli.ask(short, identity)).rejects.toThrow(/^CODEX_TIMEOUT$/u);
    await expect(cli.ask(question, identity, AbortSignal.abort())).rejects.toThrow(
        /^CODEX_CANCELLED$/u
    );
    const controller = new AbortController();
    const task = cli.ask(question, identity, controller.signal);
    controller.abort();
    await expect(task).rejects.toThrow(/^CODEX_CANCELLED$/u);
    pretend('process.exit(1)');
    await expect(cli.ask(question, identity)).rejects.toThrow(/^CODEX_UNAVAILABLE$/u);
});
it('AI-ASK-07 asks an isolated Codex for an answer in the chosen form', async () => {
    const schema = {
        type: 'object',
        properties: { purpose: { type: 'string' } },
        required: ['purpose'],
        additionalProperties: false,
    };
    // The program answers with what it got on stdin and with its arguments.
    const isolated = pretend(
        "const t=require('fs').readFileSync(0,'utf8');const purpose=JSON.stringify([t,process.argv]);" +
            "const item={type:'agent_message',text:JSON.stringify({purpose})};" +
            "console.log(JSON.stringify({type:'item.completed',item}));" +
            "console.log(JSON.stringify({type:'turn.completed'}))"
    );
    const asked = { input: 'secret', schema, effort: 'medium', timeoutMs: 5000 } as const;
    const { purpose } = await new CodexStructured().ask(asked);
    const [stdin, args] = JSON.parse(String(purpose)) as [string, string[]];
    const file = path.join(home, 'auth.json');
    expect(isolated).toHaveBeenCalledExactlyOnceWith(expect.any(Function), schema, file);
    expect(stdin).toBe('secret');
    expect(args.join(' ')).not.toContain('secret');
    expect(args).toContain('model_reasoning_effort=medium');
});
