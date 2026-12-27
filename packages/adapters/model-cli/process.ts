import { execFile } from 'node:child_process';

export interface Launch {
    readonly cwd: string;
    readonly program: string;
    readonly args: readonly string[];
    readonly env: Readonly<Record<string, string>>;
}

/** Sends the text on stdin. A failure never tells what the program printed. */
export function execute(launch: Launch, text: string, signal: AbortSignal): Promise<string> {
    const { cwd, env, program, args } = launch;
    return new Promise((resolve, reject) => {
        const child = execFile(
            program,
            args,
            { cwd, env, signal, killSignal: 'SIGKILL', maxBuffer: 512 * 1024 },
            (error, stdout) => {
                if (error) reject(new Error('MODEL_EXIT'));
                else resolve(stdout);
            }
        );
        // The executable may exit (e.g. authentication) before reading its stdin.
        child.stdin?.on('error', () => child.kill('SIGKILL'));
        child.stdin?.end(text);
    });
}
