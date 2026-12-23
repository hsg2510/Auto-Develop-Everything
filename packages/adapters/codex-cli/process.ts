import { execFile } from 'node:child_process';
import { isolated, type Launch } from './sandbox.js';

const disabled = [
    'apps',
    'browser_use',
    'computer_use',
    'hooks',
    'image_generation',
    'memories',
    'multi_agent',
    'plugins',
    'shell_snapshot',
    'shell_tool',
    'view_image',
];
const fixed = [
    '--no-daemon',
    '-a',
    'never',
    'exec',
    '--ephemeral',
    '--ignore-user-config',
    '--ignore-rules',
    '--skip-git-repo-check',
    '--sandbox',
    'read-only',
    '--json',
    '--output-schema',
    'schema.json',
    ...disabled.flatMap((name) => ['--disable', name]),
    '-c',
    'web_search=disabled',
    '-c',
    'project_doc_max_bytes=0',
];

type Effort = 'low' | 'medium';
export function flags(effort: Effort): string[] {
    return [...fixed, '-c', 'model_reasoning_effort=' + effort, '-'];
}

export function execute(launch: Launch, text: string, signal: AbortSignal): Promise<string> {
    const { cwd, env, program, args } = launch;
    return new Promise((resolve, reject) => {
        const child = execFile(
            program,
            args,
            { cwd, env, signal, killSignal: 'SIGKILL', maxBuffer: 512 * 1024 },
            (error, stdout) => {
                if (error) reject(new Error('CODEX_EXIT'));
                else resolve(stdout);
            }
        );
        // The executable may exit (e.g. authentication) before reading its stdin.
        child.stdin?.on('error', () => child.kill('SIGKILL'));
        child.stdin?.end(text);
    });
}

export interface CodexCall {
    readonly input: string;
    /** Strict JSON schema of the answer. */
    readonly schema: Record<string, unknown>;
    readonly effort: Effort;
    readonly timeoutMs: number;
}
export async function runCodex(call: CodexCall, cancel?: AbortSignal): Promise<string> {
    if (cancel?.aborted === true) throw new Error('CODEX_CANCELLED');
    const deadline = AbortSignal.timeout(call.timeoutMs);
    const signal = cancel ? AbortSignal.any([cancel, deadline]) : deadline;
    const run = (launch: Launch) =>
        execute({ ...launch, args: [...launch.args, ...flags(call.effort)] }, call.input, signal);
    try {
        return await isolated(run, call.schema);
    } catch {
        if (deadline.aborted) throw new Error('CODEX_TIMEOUT');
        if (signal.aborted) throw new Error('CODEX_CANCELLED');
        throw new Error('CODEX_UNAVAILABLE');
    }
}
