import type { ReportView } from '@ade/contracts';
import type { RunRef, RunStore } from '@ade/ports';

/** The text that identifies the account can be a person's name. Only a resumed run needs it. */
export function withoutAccountLabel(view: ReportView): ReportView {
    const { autonomy } = view;
    if (!autonomy?.login) return view;
    const { role, account, policy } = autonomy.login;
    return { ...view, autonomy: { ...autonomy, login: { role, account, policy } } };
}
/** An interrupted run may have attempts that no commit has settled yet. */
export function readRun(store: RunStore, { serviceId, runId }: RunRef): ReportView {
    const view = store.load(serviceId, runId);
    if (!view.autonomy || view.run.stopReason !== null) return view;
    const { unsettled } = store.history({ serviceId, runId });
    return { ...view, attempts: [...view.attempts, ...unsettled] };
}
