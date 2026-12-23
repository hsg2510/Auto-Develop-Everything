import type { Bug, Charter, QaGate, QaLedger, QaOutcome } from '@ade/contracts';
import type { Clock, QaArchivePort, QaProjectPort } from '@ade/ports';
import {
    BugLog,
    evaluateGate,
    pruneLedger,
    recordResult,
    testsNaming,
    type Finding,
    type QaState,
} from '@ade/quality';

export interface DeskFiles {
    readonly project: QaProjectPort;
    readonly archive: QaArchivePort;
    readonly clock: Clock;
}
export interface DeskPlace {
    readonly project: string;
    readonly runId: string;
}

/** Owns every result of one run. A bug is stored at once, so that an interruption loses none. */
export class Desk {
    readonly #log: BugLog;
    readonly #touched = new Map<string, Bug>();
    readonly #outcomes: QaOutcome[] = [];
    readonly #bugFiles = new Set<string>();
    #ledger: QaLedger;
    constructor(
        private readonly loaded: QaState,
        private readonly place: DeskPlace,
        private readonly files: DeskFiles
    ) {
        this.#log = new BugLog(loaded.bugs);
        this.#ledger = pruneLedger(loaded.ledger, loaded.specs);
    }
    get state(): QaState {
        return { ...this.loaded, bugs: this.#log.all(), ledger: this.#ledger };
    }
    get outcomes(): readonly QaOutcome[] {
        return this.#outcomes;
    }
    get bugs(): readonly Bug[] {
        return [...this.#touched.values()];
    }
    get bugFiles(): readonly string[] {
        return [...this.#bugFiles];
    }
    async report(finding: Finding, capture: Uint8Array | undefined): Promise<Bug> {
        const bug = this.#log.report(finding, this.files.clock.now());
        const name = await this.keep(bug.id, capture);
        await this.#save(bug, name);
        return bug;
    }
    async settle(id: string, reproduced: boolean, capture?: Uint8Array): Promise<Bug> {
        const tested = testsNaming(id, this.loaded.tests).length > 0;
        const bug = this.#log.settle(id, { reproduced, tested }, this.files.clock.now());
        await this.#save(bug, await this.keep(id, capture));
        return bug;
    }
    /** Stores a capture of this run and returns its file name. */
    async keep(name: string, capture: Uint8Array | undefined): Promise<string | null> {
        if (capture === undefined) return null;
        return this.files.archive.capture(this.place.runId, name, capture);
    }
    record(outcome: QaOutcome): void {
        this.#outcomes.push(outcome);
    }
    /** Also remembers the result for later runs, as long as document and code stay the same. */
    conclude({ id, digest }: Charter, outcome: QaOutcome): void {
        this.record(outcome);
        const { result } = outcome;
        if (result === 'skipped') return;
        const at = this.files.clock.now();
        this.#ledger = recordResult(this.#ledger, { id, result, digest, at });
    }
    async finish(): Promise<QaGate> {
        await this.files.project.saveLedger(this.place.project, this.#ledger);
        return evaluateGate(this.state);
    }
    async #save(bug: Bug, capture: string | null): Promise<void> {
        const { project, runId } = this.place;
        this.#touched.set(bug.id, bug);
        const shown = capture === null ? [] : [`qa/${runId}/${capture}`];
        this.#bugFiles.add(await this.files.project.saveBug(project, bug, ...shown));
    }
}
