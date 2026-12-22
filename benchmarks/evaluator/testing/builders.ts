import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
    reportSchema,
    type ActionSpec,
    type Attempt,
    type AutonomyView,
    type Evidence,
    type FeatureRecord,
    type Observation,
    type ReportView,
    type UIState,
} from '@ade/contracts';

export const serviceId = 'site',
    runId = 'run',
    origin = 'https://example.org';
export const action: ActionSpec = {
    kind: 'click',
    name: '전시 둘러보기',
    id: 'a',
    role: 'link',
    context: 'nav',
    disabled: false,
    sensitive: false,
    ambiguous: false,
};
export const observation: Observation = {
    url: origin + '/',
    revision: 'rev',
    actions: [action],
    stable: true,
    network: [],
    dialogs: [],
    headings: [],
    summary: '',
    title: 'Museum',
};
/** Stores a snapshot like the explorer does. The directory needs an `evidence` folder. */
export async function capture(dir: string, id: string, seen = observation): Promise<Evidence> {
    const data = Buffer.from(JSON.stringify({ ...seen, revision: id }));
    const sha256 = createHash('sha256').update(data).digest('hex');
    const file = 'evidence/' + sha256 + '.json';
    await writeFile(path.join(dir, file), data);
    return {
        serviceId,
        runId,
        id,
        path: file,
        sha256,
        masked: true,
        capturedAt: 1,
        collector: 'test',
        kind: 'snapshot',
        bytes: data.length,
        expiresAt: null,
    };
}
export function record(): FeatureRecord {
    return {
        id: 'feature',
        name: action.name,
        description: '',
        category: 'nav',
        context: 'nav',
        aliases: [],
        actionIds: ['a'],
        stateIds: ['state'],
        levels: ['Discovered', 'Executed', 'Observed'],
        confidence: 0.8,
        verdict: 'UNCHECKED',
        preconditions: [],
        inputs: [],
        constraints: [],
        expectedEffects: [],
        observedEffects: ['opened'],
        sideEffects: [],
        evidenceIds: ['before', 'after'],
        claims: [
            {
                id: 'claim',
                origin: 'browser',
                level: 'Observed',
                statement: 'opened',
                attemptId: 'attempt',
                evidenceIds: ['before', 'after'],
            },
        ],
        paths: [['a']],
        checks: [],
    };
}
/** A discovered control without any observed effect. */
export function discovered(
    id: string,
    of: Pick<FeatureRecord, 'name' | 'context' | 'actionIds' | 'stateIds'>
): FeatureRecord {
    return {
        ...record(),
        ...of,
        id,
        levels: ['Discovered'],
        observedEffects: [],
        evidenceIds: of.stateIds,
        claims: [],
        paths: [],
    };
}
export function attempt(id: string, of: Partial<Attempt> = {}): Attempt {
    return {
        id,
        kind: 'explore',
        actionId: 'a',
        from: 'state',
        featureId: 'feature',
        effect: 'read',
        status: 'Observed',
        reason: null,
        startedAt: 0,
        evidenceIds: [],
        ...of,
    };
}
export interface Screen {
    readonly id: string;
    readonly template: string;
    readonly role?: string;
    readonly path?: readonly string[];
    readonly actions: readonly ActionSpec[];
}
/** A state whose evidence has the same ID as the state. */
export async function screen(dir: string, of: Screen): Promise<[UIState, Evidence]> {
    const { id, template, role, actions } = of;
    const seen = { ...observation, url: origin + template, actions };
    const state = {
        id,
        template,
        instances: [seen.url],
        observation: seen,
        evidenceIds: [id],
        path: of.path ?? [],
        ...(role === undefined ? {} : { role }),
    };
    return [state, await capture(dir, id, seen)];
}
export const autonomy: AutonomyView = {
    status: 'Finished',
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
};
export function report(of: Partial<ReportView>): ReportView {
    return reportSchema.parse({
        schemaVersion: 1,
        serviceId,
        runId,
        url: observation.url,
        profile: 'test',
        strategy: 'mixed',
        revision: 1,
        durationMs: 1,
        partial: false,
        diagnostics: [],
        scope: {
            serviceId,
            origin,
            environment: 'unknown',
            role: 'guest',
            isolated: false,
            allow: ['read'],
            ai: false,
            screenshots: false,
            policyVersion: 1,
        },
        run: {
            version: 1,
            runId,
            serviceId,
            seq: 1,
            used: 1,
            aiCalls: 0,
            stagnant: 0,
            limits: {
                maxActions: 1,
                maxDepth: 1,
                maxAi: 0,
                maxDurationMs: 1,
                stagnation: 1,
                workers: 1,
            },
            startedAt: 0,
            stopReason: 'ActionLimit',
        },
        features: [],
        states: [],
        attempts: [],
        transitions: [],
        evidence: [],
        relations: [],
        pending: [],
        scenarios: [],
        discoveries: [],
        ...of,
    });
}
