import { execFile } from 'node:child_process';

export interface Invocation {
    readonly executable: string;
    readonly args: readonly string[];
    readonly timeoutMs: number;
    readonly input?: string;
}
// The desktop tool needs the user's session, not the secrets of this process.
function environment(): Record<string, string> {
    const names = ['HOME', 'LANG', 'LOGNAME', 'PATH', 'TMPDIR', 'USER'];
    return Object.fromEntries(
        names.flatMap((name) => {
            const value = process.env[name];
            return value === undefined ? [] : [[name, value]];
        })
    );
}

/** Standard output, also after a failing exit code. Undefined when nothing was returned. */
export function run(invocation: Invocation, signal: AbortSignal): Promise<string | undefined> {
    const { executable, args, timeoutMs, input } = invocation;
    return new Promise((resolve) => {
        const child = execFile(
            executable,
            [...args],
            {
                env: environment(),
                signal,
                timeout: timeoutMs,
                killSignal: 'SIGKILL',
                maxBuffer: 256 * 1024,
            },
            (error, stdout) => {
                const interrupted = signal.aborted || error?.killed === true;
                resolve(interrupted || stdout === '' ? undefined : stdout);
            }
        );
        // The tool may exit before it has read the task.
        child.stdin?.on('error', () => child.kill('SIGKILL'));
        child.stdin?.end(input ?? '');
    });
}
