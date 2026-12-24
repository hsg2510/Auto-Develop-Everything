import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { expect, test } from '@playwright/test';
import { reportSchema, type ReportView } from '@ade/contracts';
import { startSalon, type Salon } from '../support/salon.js';

// Each test has its own website and data directory.
test.describe.configure({ mode: 'parallel' });
const entry = path.resolve('apps/cli/dist/index.js');
interface Answer {
    readonly serviceId: string;
    readonly runId: string;
}
/** The real command line against a website that nobody isolated for the test. */
class Terminal {
    private constructor(
        readonly salon: Salon,
        readonly root: string
    ) {}
    static async open(): Promise<Terminal> {
        return new Terminal(await startSalon(), await mkdtemp(path.join(tmpdir(), 'ade-live-')));
    }
    async [Symbol.asyncDispose](): Promise<void> {
        this.salon.close();
        await rm(this.root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
    async run(...args: readonly string[]): Promise<Answer> {
        const command = [entry, ...args, '--data-dir', this.root];
        const { stdout } = await promisify(execFile)(process.execPath, command, {
            cwd: this.root,
            timeout: 200_000,
        });
        return JSON.parse(stdout) as Answer;
    }
    explore(...more: readonly string[]): Promise<Answer> {
        const place = ['--allow-local', '--environment', 'production', '--no-ai'];
        const { origin } = this.salon;
        return this.run('explore', origin + '/', '--profile', 'test', ...place, ...more);
    }
    async view({ serviceId, runId }: Answer): Promise<ReportView> {
        const file = path.join(this.root, serviceId, runId, 'feature-map.json');
        return reportSchema.parse(JSON.parse(await readFile(file, 'utf8')));
    }
}
const names = ({ states }: ReportView) =>
    new Map(states.flatMap(({ observation: o }) => o.actions.map((a) => [a.id, a.name])));

test('changes a real website once per control and waits for a yes before it pays', async () => {
    await using terminal = await Terminal.open();
    const { salon } = terminal;
    const answer = await terminal.explore('--live-changes', '--design-host', salon.designHost);
    const view = await terminal.view(answer);
    const sent = (start: string) => salon.writes.filter((entry) => entry.startsWith(start));

    expect(sent('/likes/')).toHaveLength(1);
    expect(sent('/consults')).toHaveLength(1);
    expect(sent('/consults')[0]).toMatch(/^\/consults title=.+/u);
    // Private values are never invented, foreign records never removed, sessions never ended.
    expect(sent('/trials')).toEqual([]);
    expect(sent('/reviews/')).toEqual([]);
    expect(sent('/logout')).toEqual([]);
    expect(sent('/orders/')).toEqual([]);
    expect(view.states.map(({ observation }) => new URL(observation.url).pathname)).toEqual(
        expect.arrayContaining(['/reviews', '/questions', '/consult/done'])
    );
    const requests = view.autonomy?.interventions ?? [];
    expect(requests.map(({ kind }) => kind)).toEqual(['PaymentConfirmation']);

    const [request] = requests;
    if (request?.condition.type !== 'payment') throw new Error('No payment request');
    const { stateId } = request.condition.location;
    const asked = view.states.find(({ id }) => id === stateId);
    await terminal.run('resolve', request.id, '--approve');
    await terminal.run('resume', answer.runId);
    const lesson = new URL(asked?.observation.url ?? '').pathname.replace('/lessons/', '');
    expect(sent('/orders/')).toEqual(['/orders/' + lesson]);
    expect(sent('/likes/')).toHaveLength(1);
    expect(sent('/consults')).toHaveLength(1);
});

test('LOGIN-WALL-01 LOGIN-WALL-04 LOGIN-WALL-06 opens the form of a visitor but never sends it without its password', async () => {
    await using terminal = await Terminal.open();
    const { salon } = terminal;
    const answer = await terminal.explore('--live-changes', '--design-host', salon.designHost);
    const view = await terminal.view(answer);
    const sent = salon.writes.filter((entry) => entry.startsWith('/guestbook'));
    expect(sent).toEqual(['/guestbook/form']);

    const opened = view.states.find(({ observation }) =>
        observation.actions.some(({ name }) => name === '남길 말')
    );
    expect(opened?.observation.access).toBeUndefined();
    const send = opened?.observation.actions.find(({ name }) => name === '등록');
    const waiting = view.pending.filter(({ actionId }) => actionId === send?.id);
    expect(new Set(waiting.map(({ reason }) => reason))).toEqual(new Set(['password-needed']));
});

test('only reads a real website by default and says why it could not use its controls', async () => {
    await using terminal = await Terminal.open();
    const { salon } = terminal;
    const view = await terminal.view(await terminal.explore());
    expect(salon.writes).toEqual([]);
    const covered = view.attempts.filter(({ reason }) => reason === 'target-covered');
    expect(covered.length).toBeGreaterThan(0);
    const [hidden] = view.states.flatMap(({ observation }) => observation.outside ?? []);
    expect(hidden).toEqual({ host: salon.designHost, kind: 'style', loaded: false });

    const plain = ['--design-host', salon.designHost, '--no-screenshots'];
    const styled = await terminal.view(await terminal.explore(...plain));
    // Captures belong to the report unless somebody does not want them.
    expect(view.states.filter(({ picture }) => picture === undefined)).toEqual([]);
    expect(styled.evidence.filter(({ kind }) => kind === 'screenshot')).toEqual([]);
    expect(salon.writes).toEqual([]);
    expect(styled.attempts.filter(({ reason }) => reason === 'target-covered')).toEqual([]);
    const opened = new Set(styled.attempts.map(({ actionId }) => names(styled).get(actionId)));
    // Its name speaks of a check, but the link only leads to a page.
    expect(opened).toContain('확인하고 고르는 후기');
    expect(opened).toContain('환불이 되나요?');
    expect(opened).not.toContain('찜하기');
});
