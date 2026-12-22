import type { Effect, ExploreRequest, RunCard, Scope } from '@ade/contracts';

/** What the form holds. Text stays text until it is sent. */
export interface Draft {
    readonly url: string;
    readonly environment: Scope['environment'];
    readonly profile: 'quick' | 'standard' | 'deep';
    readonly allowLocal: boolean;
    // Confirms an isolated sandbox with disposable data. Nothing is changed without it.
    readonly isolated: boolean;
    readonly allow: readonly Effect[];
    readonly login: 'ask' | 'explore' | 'never';
    readonly accountLabel: string;
    readonly ai: boolean;
    readonly screenshots: boolean;
    readonly workers: number;
    readonly since: boolean;
}
export const emptyDraft: Draft = {
    url: '',
    environment: 'unknown',
    profile: 'deep',
    allowLocal: false,
    isolated: false,
    allow: [],
    login: 'ask',
    accountLabel: '',
    ai: false,
    screenshots: true,
    workers: 2,
    since: false,
};
export const changing = ['input', 'create', 'update', 'delete'] as const;

function originOf(url: string): string | null {
    return URL.canParse(url) ? new URL(url).origin : null;
}
/** The run that an exploration of changes would build on. */
export function findBase(draft: Draft, runs: readonly RunCard[]): RunCard | undefined {
    const origin = originOf(draft.url);
    return runs.find(
        (run) =>
            run.origin === origin &&
            run.environment === draft.environment &&
            run.status === 'Finished' &&
            run.stopReason !== 'Failed'
    );
}
/** Whether an earlier run looked at the same target, so that the two can be compared. */
export function comparable(run: RunCard, runs: readonly RunCard[]): boolean {
    return runs.some(
        (other) =>
            other.startedAt < run.startedAt &&
            other.origin === run.origin &&
            other.environment === run.environment &&
            other.role === run.role
    );
}
export function toRequest(draft: Draft, base?: RunCard): ExploreRequest {
    const { url, environment, profile, allowLocal, ai, screenshots, workers, login } = draft;
    const isolated = environment === 'sandbox' && draft.isolated;
    const label = draft.accountLabel.trim();
    return {
        url: url.trim(),
        environment,
        profile,
        allowLocal,
        ai,
        screenshots,
        workers,
        ...(isolated ? { isolated, allow: [...draft.allow] } : {}),
        ...(login === 'ask'
            ? {}
            : {
                  login: {
                      role: 'member',
                      account: 'primary',
                      policy: login === 'never' ? 'never' : 'auto',
                      ...(login === 'explore' && label !== '' ? { label } : {}),
                  },
              }),
        ...(draft.since && base
            ? { since: base.runId, serviceId: base.serviceId, role: base.role }
            : {}),
    };
}
