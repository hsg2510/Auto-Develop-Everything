import type { ReportView, RunEvent } from '@ade/contracts';

function unique(items: readonly { id: string }[]): Set<string> {
    const ids = new Set(items.map((item) => item.id));
    if (ids.size !== items.length) throw new Error('Duplicate record');
    return ids;
}

function checkReferences(view: ReportView): void {
    const evidence = unique(view.evidence);
    const states = unique(view.states);
    unique(view.features);
    unique(view.attempts);
    unique(view.transitions);
    unique(view.scenarios);
    for (const item of view.evidence) {
        if (item.serviceId !== view.serviceId || item.runId !== view.runId || !item.masked) {
            throw new Error('Unsafe or foreign evidence');
        }
    }
    for (const feature of view.features) {
        unique(feature.claims);
        if (!feature.stateIds.every((id) => states.has(id))) throw new Error('Missing state');
    }
    const entities = [...view.states, ...view.features, ...view.attempts, ...view.transitions];
    for (const row of entities) {
        if (!row.evidenceIds.every((id) => evidence.has(id))) throw new Error('Missing evidence');
    }
}

function checkAutonomy(view: ReportView): void {
    if (!view.autonomy) return;
    const { interventions, resources, sessions } = view.autonomy;
    unique(interventions);
    unique(resources);
    unique(sessions);
    for (const item of [...interventions, ...resources]) {
        if (item.serviceId !== view.serviceId || item.runId !== view.runId) {
            throw new Error('Foreign record');
        }
    }
}

export function validateView(
    view: ReportView,
    serviceId: string,
    runId: string,
    revision: number
): void {
    if (
        view.serviceId !== serviceId ||
        view.runId !== runId ||
        view.revision !== revision ||
        view.scope.serviceId !== serviceId ||
        view.run.serviceId !== serviceId ||
        view.run.runId !== runId ||
        view.run.seq !== revision
    )
        throw new Error('Mismatched snapshot');
    checkReferences(view);
    checkAutonomy(view);
}

export function validateEvent(view: ReportView, event: RunEvent): void {
    if (
        event.serviceId !== view.serviceId ||
        event.runId !== view.runId ||
        event.seq !== view.revision
    ) {
        throw new Error('Mismatched event');
    }
}
