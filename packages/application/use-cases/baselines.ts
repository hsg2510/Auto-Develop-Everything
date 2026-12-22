import type { ReportView, Scope } from '@ade/contracts';
import { Baseline } from '@ade/knowledge';
import type { RunCatalog, RunListing, RunRef, RunStore } from '@ade/ports';

// An incremental run may itself build on another one. Older knowledge adds little.
const MAX_CHAIN = 5;
type Target = Pick<Scope, 'serviceId' | 'origin' | 'environment' | 'role'>;

export function sameTarget(run: Target, other: Target): boolean {
    return (['serviceId', 'origin', 'environment', 'role'] as const).every(
        (key) => run[key] === other[key]
    );
}
function usable({ status, stopReason }: RunListing): boolean {
    return status === 'Finished' && stopReason !== 'Failed';
}

/** Finds the earlier run that an incremental one builds on. */
export class BaselineFinder {
    constructor(
        private readonly store: RunStore,
        private readonly catalog: RunCatalog
    ) {}
    choose(scope: Scope, since: string): Baseline {
        if (since === 'latest') {
            const latest = this.catalog.list().find((run) => usable(run) && sameTarget(run, scope));
            if (!latest) throw new Error('No earlier run');
            return this.load(latest);
        }
        const run = this.catalog.listing(since);
        if (!sameTarget(run, scope)) throw new Error('Baseline does not match');
        if (!usable(run)) throw new Error('Baseline is not finished');
        return this.load(run);
    }
    /** A finished run never changes, so a resumed run finds the same baseline again. */
    load({ serviceId, runId }: RunRef): Baseline {
        const newest = this.store.load(serviceId, runId);
        return new Baseline(newest, this.foundations(newest));
    }
    /** The runs that a run was built on, newest first. */
    foundations({ serviceId, autonomy }: ReportView): readonly ReportView[] {
        const older: ReportView[] = [];
        let next = autonomy?.baseline?.runId;
        while (next !== undefined && older.length < MAX_CHAIN - 1) {
            const view = this.store.load(serviceId, next);
            older.push(view);
            next = view.autonomy?.baseline?.runId;
        }
        return older;
    }
}
