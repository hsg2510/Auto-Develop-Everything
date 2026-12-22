import type {
    Attempt,
    AutonomyView,
    Checkpoint,
    Evidence,
    InterventionRecord,
    Lease,
    LedgerChange,
    ReportView,
    ResourceRecord,
    RunEvent,
    RunStatus,
    UIState,
} from '@ade/contracts';
import type { CommitDetail, Fence, RunRef } from '@ade/ports';

const origin = 'https://example.test';

/** Small consistent records for one run. */
export class RunFactory {
    readonly ref: RunRef;
    constructor(
        readonly runId = 'trial',
        readonly serviceId = 'alpha'
    ) {
        this.ref = { serviceId, runId };
    }

    view(
        revision: number,
        patch: Partial<ReportView> = {},
        status: RunStatus = 'Running'
    ): ReportView {
        const limits = {
            maxActions: 9999,
            maxDepth: 9,
            maxAi: 9,
            maxDurationMs: 9999,
            stagnation: 9999,
            workers: 3,
        };
        return {
            schemaVersion: 2,
            ...this.ref,
            revision,
            url: origin,
            profile: 'test',
            strategy: 'mixed',
            scope: {
                serviceId: this.serviceId,
                origin,
                environment: 'sandbox',
                role: 'guest',
                isolated: true,
                allow: ['read'],
                ai: false,
                screenshots: false,
                policyVersion: 2,
            },
            run: {
                version: 1,
                ...this.ref,
                seq: revision,
                used: patch.attempts?.length ?? 0,
                aiCalls: 0,
                stagnant: 0,
                limits,
                startedAt: 1,
                stopReason: status === 'Finished' ? 'Exhausted' : null,
                lifecycle: { status, activeMs: revision * 10, activeSince: null, resumes: 0 },
            },
            durationMs: 1,
            partial: false,
            diagnostics: [],
            features: [],
            relations: [],
            states: [],
            transitions: [],
            attempts: [],
            evidence: [],
            scenarios: [],
            pending: [],
            discoveries: [],
            ...patch,
        };
    }

    event(seq: number): RunEvent {
        return { ...this.ref, id: `event-${String(seq)}`, seq, kind: 'ObservationRecorded' };
    }

    detail(seq: number, fence: Fence, ...changes: readonly LedgerChange[]): CommitDetail {
        const usage = { used: 0, aiCalls: 0, stagnant: 0, activeMs: 0 };
        const recorded = changes.length > 0 ? changes : [{ type: 'started' } as const];
        return {
            fence,
            entry: { version: 1, seq, at: 1000, usage, warnings: [], changes: recorded },
        };
    }

    checkpoint(seq: number): Checkpoint {
        return {
            version: 1,
            ...this.ref,
            seq,
            createdAt: 1,
            cause: 'interval',
            formats: { policy: 2, strategy: 1, fingerprint: 1, ledger: 1 },
            sha256: 'c'.repeat(64),
            payload: '{}',
        };
    }

    evidence(id: string): Evidence {
        return {
            id,
            ...this.ref,
            kind: 'snapshot',
            path: `evidence/${'a'.repeat(64)}.json`,
            sha256: 'a'.repeat(64),
            bytes: 2,
            capturedAt: 1,
            collector: 'test',
            masked: true,
            expiresAt: null,
        };
    }

    autonomy(patch: Partial<AutonomyView> = {}): AutonomyView {
        return {
            status: 'Running',
            mode: 'autonomous',
            login: null,
            sessions: [],
            interventions: [],
            requirements: [],
            resources: [],
            unresolvedWrites: [],
            workers: [],
            recoveries: [],
            experiments: [],
            plans: [],
            hypotheses: [],
            amendments: [],
            ...patch,
        };
    }

    intervention(id: string, patch: Partial<InterventionRecord> = {}): InterventionRecord {
        return {
            id,
            ...this.ref,
            key: id,
            kind: 'PermissionRequired',
            status: 'Waiting',
            reason: 'approval',
            guide: '',
            condition: { type: 'permission', effect: 'create' },
            recheck: '',
            affected: [],
            createdAt: 1,
            updatedAt: 1,
            history: [],
            ...patch,
        };
    }

    resource(id: string, attemptId: string, patch: Partial<ResourceRecord> = {}): ResourceRecord {
        return {
            id,
            ...this.ref,
            role: 'guest',
            kind: 'visit',
            marker: 'ade-abcdef-1',
            attemptId,
            createdAt: 1,
            basis: 'marker',
            evidenceIds: [],
            location: { role: 'guest', stateId: null, path: [] },
            appearance: '',
            dependsOn: [],
            cleanup: { status: 'Pending', reason: null, attemptIds: [], updatedAt: 1 },
            ...patch,
        };
    }
}

export function attempt(id: string, patch: Partial<Attempt> = {}): Attempt {
    return {
        id,
        kind: 'explore',
        actionId: 'open',
        from: null,
        featureId: null,
        effect: 'read',
        status: 'Reserved',
        reason: null,
        startedAt: 1,
        evidenceIds: [],
        ...patch,
    };
}

export function lease(taskKey: string, workerId: string, epoch: number, grantedAt = 1): Lease {
    return { taskKey, workerId, epoch, grantedAt, leaseUntil: grantedAt + 100, resources: [] };
}

export function state(id: string): UIState {
    return {
        id,
        template: '/',
        instances: ['/'],
        evidenceIds: [],
        path: [],
        observation: {
            url: origin,
            title: id,
            revision: 'seen',
            actions: [],
            dialogs: [],
            headings: [],
            summary: '',
            stable: true,
            network: [],
        },
    };
}
