import { expect, it } from 'vitest';
import { execute } from './process.js';

it('sends the question on stdin and hides why a program failed', async () => {
    const launch = {
        cwd: process.cwd(),
        program: process.execPath,
        args: ['-e', 'process.stdin.pipe(process.stdout)', '--'],
        env: {},
    };
    const signal = AbortSignal.timeout(5000);
    const text = '{"goal":"질문"}';
    await expect(execute(launch, text, signal)).resolves.toBe(text);
    const failing = "console.error('secret');process.exit(1)";
    await expect(execute({ ...launch, args: ['-e', failing, '--'] }, text, signal)).rejects.toThrow(
        /^MODEL_EXIT$/u
    );
    const controller = new AbortController();
    const args = ['-e', 'setTimeout(()=>{},10000)', '--'];
    const task = execute({ ...launch, args }, text, controller.signal);
    controller.abort();
    await expect(task).rejects.toThrow('MODEL_EXIT');
});
