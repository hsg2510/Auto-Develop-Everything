import { reportSchema, type ReportView, type ReportFile, type Format } from '@ade/contracts';
import type { ReportRenderer } from '@ade/ports';
import { projectBranches } from './branches.js';
import { projectCatalog } from './catalog.js';
import { projectFlow } from './flow.js';
import { projectTree, type TreeEntry } from './tree.js';
import { renderHtml } from './html.js';
import { validateReport } from './validate.js';

export { ReportLabels } from './labels.js';
export { SourceDigest, type DigestItem } from './digest.js';

/** Keeps a report small enough to open and send. Further captures stay beside it as files. */
const MAX_EMBEDDED = 16_000_000;
function embed(captures: ReadonlyMap<string, Uint8Array>): Readonly<Record<string, string>> {
    let left = MAX_EMBEDDED;
    const chosen = [...captures].filter(([, data]) => {
        if (data.byteLength > left) return false;
        left -= data.byteLength;
        return true;
    });
    return Object.fromEntries(
        chosen.map(([id, data]) => [id, Buffer.from(data).toString('base64')])
    );
}

export class ReportBundleBuilder {
    readonly #parts = new Map<Format, ReportFile>();
    readonly #view: ReportView;
    readonly #tree: readonly TreeEntry[];
    constructor(
        input: ReportView,
        private readonly captures: ReadonlyMap<string, Uint8Array> = new Map()
    ) {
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
                const flow = projectFlow(this.#view);
                const catalog = projectCatalog(this.#view, flow);
                this.#parts.set(format, {
                    name: 'index.html',
                    content: renderHtml(this.#view, {
                        tree: this.#tree,
                        flow,
                        catalog,
                        branches: projectBranches(flow, catalog),
                        captures: embed(this.captures),
                    }),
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
    render(
        view: ReportView,
        formats: readonly Format[],
        captures?: ReadonlyMap<string, Uint8Array>
    ): readonly ReportFile[] {
        const builder = new ReportBundleBuilder(view, captures);
        for (const format of formats) builder.add(format);
        return builder.build();
    }
}
