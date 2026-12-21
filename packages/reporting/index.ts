import { reportSchema, type ReportView, type ReportFile, type Format } from '@ade/contracts';
import type { ReportRenderer } from '@ade/ports';
import { projectTree, type TreeEntry } from './tree.js';
import { renderHtml } from './html.js';

function validate(view: ReportView): void {
    const { serviceId, runId, run, revision } = view;
    if (
        run.runId !== runId ||
        run.serviceId !== serviceId ||
        view.scope.serviceId !== serviceId ||
        run.seq !== revision
    )
        throw new Error('Inconsistent report revision');
    const ids = new Set<string>();
    for (const item of view.evidence) {
        if (
            item.serviceId !== serviceId ||
            item.runId !== runId ||
            !item.masked ||
            ids.has(item.id)
        )
            throw new Error('Invalid evidence scope');
        const extension = item.kind === 'screenshot' ? 'png' : 'json';
        if (item.path !== 'evidence/' + item.sha256 + '.' + extension)
            throw new Error('Unsafe evidence link');
        ids.add(item.id);
    }
    checkEvidence(view, ids);
}
function checkEvidence(view: ReportView, ids: ReadonlySet<string>): void {
    const claims = view.features.flatMap((f) => f.claims);
    for (const entry of [
        ...view.features,
        ...claims,
        ...view.states,
        ...view.attempts,
        ...view.transitions,
    ]) {
        if (entry.evidenceIds.some((id) => !ids.has(id)))
            throw new Error('Missing evidence reference');
    }
}

export class ReportBundleBuilder {
    readonly #parts = new Map<Format, ReportFile>();
    readonly #view: ReportView;
    readonly #tree: readonly TreeEntry[];
    constructor(input: ReportView) {
        const view = reportSchema.parse(input);
        validate(view);
        this.#view = view;
        this.#tree = projectTree(view);
    }
    add(format: Format): this {
        if (this.#parts.has(format)) throw new Error('Duplicate report format');
        switch (format) {
            case 'json': {
                this.#parts.set(format, {
                    name: 'feature-map.json',
                    content: JSON.stringify(this.#view, null, 2),
                });
                break;
            }
            case 'html': {
                this.#parts.set(format, {
                    name: 'index.html',
                    content: renderHtml(this.#view, this.#tree),
                });
                break;
            }
        }
        return this;
    }
    build(): readonly ReportFile[] {
        if (this.#parts.size === 0) throw new Error('Missing report');
        return Array.from(this.#parts.values(), (file) => ({ ...file }));
    }
}

export class ReportBundleRenderer implements ReportRenderer {
    render(view: ReportView, formats: readonly Format[]): readonly ReportFile[] {
        const builder = new ReportBundleBuilder(view);
        for (const format of formats) builder.add(format);
        return builder.build();
    }
}
