import { randomUUID } from 'node:crypto';
import type { Attempt, Reconciliation, RecoveryRecord, ResourceRecord } from '@ade/contracts';
import type { Reconstruction } from './checkpoint.js';
import type { RunJournal } from './journal.js';
import type { Navigator } from './navigator.js';
import { isMutation } from './scheduler.js';
import type { RecordLookup } from './lookup.js';
import type { WriteDesk } from './writes.js';

type Cause = RecoveryRecord['cause'];

/** Decides what happened to every attempt that a stopped process left open. */
export class RecoveryDesk {
    constructor(
        private readonly journal: RunJournal,
        private readonly writes: WriteDesk,
        private readonly lookup: RecordLookup
    ) {}
    async run(
        navigator: Navigator,
        found: Reconstruction,
        unsettled: readonly Attempt[],
        cause: Cause
    ): Promise<void> {
        const reconciled: Reconciliation[] = [];
        // Reading first: a lookup needs the lane that an interrupted lookup still occupies.
        const ordered = unsettled.toSorted((a, b) => this.#weight(a) - this.#weight(b));
        for (const attempt of ordered) reconciled.push(await this.#reconcile(navigator, attempt));
        const { checkpointSeq, replayed, discarded } = found;
        const record: RecoveryRecord = {
            id: 'recovery-' + randomUUID(),
            at: this.journal.now,
            cause,
            checkpointSeq,
            replayed,
            discarded: [...discarded],
            reconciled,
        };
        await this.journal.commit('RecoveryRecorded', [{ type: 'recovery', record }]);
    }
    #weight({ effect, status }: Attempt): number {
        return status === 'Dispatching' && isMutation(effect) ? 1 : 0;
    }
    async #reconcile(navigator: Navigator, attempt: Attempt): Promise<Reconciliation> {
        const { id: attemptId, status, effect, kind } = attempt;
        const marker = attempt.marker ?? null;
        if (status === 'Reserved') {
            // The dispatch note is written before the browser call, so nothing was sent.
            await this.#close(attempt, 'Rejected', 'not-dispatched');
            const outcome = 'not-dispatched';
            return { attemptId, marker, outcome, reason: '브라우저 호출 전에 중단됨' };
        }
        if (!isMutation(effect)) {
            await this.#close(attempt, 'Unknown', 'interrupted');
            const outcome = 'requeued';
            return { attemptId, marker, outcome, reason: '읽기 동작이라 다시 실행할 수 있음' };
        }
        if (kind === 'cleanup') return this.#cleanup(navigator, attempt);
        const settles = this.#task(attempt);
        const doubt = { attempt, path: this.#path(attempt), reason: 'interrupted', settles };
        const result = await this.writes.settle(navigator, doubt);
        const proven = result === 'found';
        return {
            attemptId,
            marker,
            outcome: proven ? 'confirmed' : 'unresolved',
            reason: proven
                ? '표식이 일치하는 레코드 한 건을 확인함'
                : '레코드를 한 건으로 확정하지 못함: ' + result,
        };
    }
    #path({ from }: Attempt) {
        return from === null ? [] : (this.journal.record.pathTo(from) ?? []);
    }
    // The queue still holds the task, because taking it was never committed.
    #task({ from, actionId }: Attempt) {
        const { scheduler } = this.journal.record;
        const key = from === null ? undefined : scheduler.keyOf(from, actionId);
        return key === undefined ? undefined : { taskKey: key };
    }
    async #close(attempt: Attempt, status: 'Rejected' | 'Unknown', reason: string): Promise<void> {
        await this.journal.commit('AttemptFinished', [
            { type: 'failed', attempt: { ...attempt, status, reason }, settles: null },
        ]);
    }
    /** A deletion is proven by the record being gone from the screen that listed it. */
    async #cleanup(navigator: Navigator, attempt: Attempt): Promise<Reconciliation> {
        const { resources } = this.journal.record.autonomy;
        const marker = attempt.marker ?? null;
        const item = marker === null ? undefined : resources.byMarker(marker);
        const result = item && (await this.lookup.inspect(navigator, item));
        await this.#close(attempt, 'Unknown', 'interrupted');
        const gone = item !== undefined && result?.status === 'missing';
        if (item) await this.#record(this.#removed(item, attempt.id, gone));
        return {
            marker,
            attemptId: attempt.id,
            outcome: gone ? 'confirmed' : 'unresolved',
            reason: gone ? '레코드가 조회 화면에서 사라짐' : '레코드가 남아 있을 수 있음',
        };
    }
    #removed(item: ResourceRecord, attemptId: string, gone: boolean): ResourceRecord {
        const { resources } = this.journal.record.autonomy;
        const { now } = this.journal;
        resources.begin(item.id, attemptId, now);
        return gone
            ? resources.cleaned(item.id, now)
            : resources.failed(item.id, 'interrupted', now);
    }
    async #record(record: ResourceRecord): Promise<void> {
        await this.journal.commit('ResourceChanged', [{ type: 'resource', record }]);
    }
}
