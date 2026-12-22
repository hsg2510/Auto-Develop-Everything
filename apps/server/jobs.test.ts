import { expect, it } from 'vitest';
import type { Launched } from '@ade/sdk';
import { Jobs } from './jobs.js';

type Receipt = Awaited<Launched['done']>;
function work(runId: string) {
    const { promise: done, resolve, reject } = Promise.withResolvers<Receipt>();
    const launched: Launched = { ref: { serviceId: 'svc', runId }, done };
    const finish = () => {
        resolve({ serviceId: 'svc', runId, revision: 1, files: [], stopReason: null, features: 0 });
    };
    return { start: () => Promise.resolve(launched), finish, reject };
}
it('explores two runs at a time', async () => {
    const jobs = new Jobs(() => null);
    const [one, two, three] = [work('one'), work('two'), work('three')];
    // Both are still starting when the third one asks.
    const started = [jobs.explore(one.start), jobs.explore(two.start)];
    await expect(jobs.explore(three.start)).rejects.toMatchObject({
        code: 'busy',
        retryable: true,
    });
    await Promise.all(started);
    await expect(jobs.explore(three.start)).rejects.toMatchObject({ status: 409 });
    one.finish();
    await expect
        .poll(() => jobs.explore(three.start).catch(() => null))
        .toMatchObject({ runId: 'three' });
});
it('gives the place back when a run cannot start', async () => {
    const jobs = new Jobs(() => null);
    for (let turn = 0; turn < 3; turn++)
        await expect(
            jobs.explore(() => Promise.reject(new Error('No earlier run')))
        ).rejects.toThrow('No earlier run');
    await expect(jobs.explore(work('one').start)).resolves.toMatchObject({ runId: 'one' });
});
it('keeps the reason of a failure until the next order', async () => {
    const lines: string[] = [];
    const jobs = new Jobs((line) => lines.push(line));
    jobs.order('one', () => Promise.reject(new Error('secret detail')));
    await expect.poll(() => jobs.problem('one')).toMatchObject({ code: 'internal' });
    expect(lines).toHaveLength(1);
    expect(lines.join('')).not.toContain('secret');
    jobs.order('one', () => Promise.resolve());
    expect(jobs.problem('one')).toBeNull();
});
it('pauses what still explores and waits for it', async () => {
    const jobs = new Jobs(() => null);
    const [one, two] = [work('one'), work('two')];
    await jobs.explore(one.start);
    await jobs.explore(two.start);
    const paused: string[] = [];
    await jobs.stop((runId) => {
        paused.push(runId);
        (runId === 'one' ? one : two).finish();
        // A run that cannot be paused must not keep the others from being stored.
        return runId === 'one'
            ? Promise.reject(new Error('Run did not answer'))
            : Promise.resolve();
    });
    expect(paused).toEqual(['one', 'two']);
});
it('also pauses a run that was still being created when the server stopped', async () => {
    const jobs = new Jobs(() => null);
    const one = work('one');
    const { promise: created, resolve: create } = Promise.withResolvers<Launched>();
    const started = jobs.explore(() => created);
    const paused: string[] = [];
    const stopped = jobs.stop((runId) => {
        paused.push(runId);
        one.finish();
        return Promise.resolve();
    });
    create(one.start());
    await Promise.all([started, stopped]);
    expect(paused).toEqual(['one']);
});
