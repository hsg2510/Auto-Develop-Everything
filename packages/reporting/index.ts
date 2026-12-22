import { reportSchema, type ReportView, type ReportFile, type Format } from '@ade/contracts';
import type { ReportRenderer } from '@ade/ports';
import { projectTree, type TreeEntry } from './tree.js';
import { renderHtml } from './html.js';
import { validateReport } from './validate.js';

export { ReportLabels } from './labels.js';
export { SourceDigest, type DigestItem } from './digest.js';

export class ReportBundleBuilder {
    readonly #parts = new Map<Format, ReportFile>();
    readonly #view: ReportView;
    readonly #tree: readonly TreeEntry[];
    constructor(input: ReportView) {
        const view = reportSchema.parse(input);
        validateReport(view);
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
