import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ModelCli } from './cli.js';
import * as sandbox from './sandbox.js';
import { LoginRequired } from './trouble.js';

vi.mock('./sandbox.js', async (load) => {
    const original = await load<typeof sandbox>();
    return { ...original, ensureConfinement: vi.fn(original.ensureConfinement) };
});

const steps: string[] = [];
class Signed extends ModelCli {
    constructor(private readonly login = true) {
        super('CLAUDE');
    }
    protected signedIn(): Promise<void> {
        steps.push('login');
        return this.login
            ? Promise.resolve()
            : Promise.reject(new LoginRequired('CLAUDE_TOKEN_REQUIRED'));
    }
    protected async run(): Promise<string> {
        await this.signedIn();
        steps.push('run');
        return 'answer';
    }
    protected answerOf(output: string): unknown {
        return output;
    }
}
const question = { input: '', schema: {}, effort: 'low', timeoutMs: 5000 } as const;
function same(value: unknown): unknown {
    return value;
}
function confining(check: (signal?: AbortSignal) => Promise<void>): void {
    vi.mocked(sandbox.ensureConfinement).mockImplementation((signal) => {
        steps.push('isolation');
        return check(signal);
    });
}
beforeEach(() => {
    steps.length = 0;
    vi.spyOn(process, 'platform', 'get').mockReturnValue('linux');
});
afterEach(() => {
    vi.restoreAllMocks();
});

it('AI-PROVIDER-18 checks the isolation once and before the login', async () => {
    confining(() => Promise.resolve());
    await new Signed().ready();
    expect(steps.splice(0)).toEqual(['isolation', 'login']);
    await expect(new Signed().ask(question, same)).resolves.toBe('answer');
    expect(steps.splice(0)).toEqual(['isolation', 'login', 'run']);
    await expect(new Signed(false).ready()).rejects.toThrow(/^CLAUDE_TOKEN_REQUIRED$/u);
    await expect(new Signed(false).ask(question, same)).rejects.toThrow(/^CLAUDE_TOKEN_REQUIRED$/u);
});
it.each(['/usr/bin/no-such-bwrap', '/usr/bin/false'])(
    'AI-PROVIDER-18 neither asks for a login nor starts the CLI if %s stands for bwrap',
    async (program) => {
        confining((signal) => sandbox.probe(signal, program));
        const cli = new Signed(false);
        await expect(cli.ready()).rejects.toThrow(/^MODEL_SANDBOX_UNAVAILABLE$/u);
        await expect(cli.ask(question, same)).rejects.toThrow(/^MODEL_SANDBOX_UNAVAILABLE$/u);
        expect(steps).toEqual(['isolation', 'isolation']);
    }
);
it('AI-PROVIDER-18 tells a cancellation and a timeout during the check apart', async () => {
    await sandbox.inFolder(async (cwd) => {
        const slow = path.join(cwd, 'slow');
        await writeFile(slow, '#!/bin/sh\nexec sleep 10\n', { mode: 0o755 });
        confining((signal) => sandbox.probe(signal, slow));
        const cli = new Signed();
        const short = { ...question, timeoutMs: 50 };
        await expect(cli.ask(short, same)).rejects.toThrow(/^CLAUDE_TIMEOUT$/u);
        const cancel = AbortSignal.timeout(50);
        await expect(cli.ask(question, same, cancel)).rejects.toThrow(/^CLAUDE_CANCELLED$/u);
        expect(steps).toEqual(['isolation', 'isolation']);
    });
});
