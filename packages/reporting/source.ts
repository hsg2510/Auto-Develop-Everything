import type { DigestItem, SourceDigest } from './digest.js';
import type { ReportSection, SectionSource } from './sections.js';
import type { ReportUi } from './ui.js';

/** The code of the project next to what the browser saw. */
export class ReportSource implements SectionSource {
    readonly kicker = 'SOURCE';
    readonly collected = true;
    #sections: readonly ReportSection[] | undefined;
    constructor(
        private readonly ui: ReportUi,
        private readonly digest: SourceDigest
    ) {}
    sections(): readonly ReportSection[] {
        this.#sections ??= this.digest.sections().map(({ items, ...text }) => ({
            ...text,
            note: String(items.length) + '건',
            urgent: text.key === 'conflicts' && items.length > 0,
            intro: text.key === 'links' ? [this.project()] : [],
            items: items.map((item) => this.item(item)),
        }));
        return this.#sections;
    }
    private project(): HTMLElement {
        const box = this.ui.element('div', '', 'facts');
        for (const [name, values] of this.digest.project()) this.ui.field(box, name, values);
        const { source } = this.ui.data;
        if (source) box.append(this.ui.proof(source.evidenceId, false));
        return box;
    }
    private item({ id, title, badges, lines, featureIds }: DigestItem): HTMLElement {
        const u = this.ui;
        const box = u.record(id, title, badges);
        for (const [name, values] of lines) u.field(box, name, values);
        u.field(
            box,
            '기능',
            featureIds.map((featureId) => u.link('tree', featureId))
        );
        return box;
    }
}
