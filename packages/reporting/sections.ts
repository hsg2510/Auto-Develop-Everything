export interface SectionText {
    readonly key: string;
    readonly title: string;
    readonly about: string;
    // Shown when the run recorded the subject and found nothing.
    readonly empty: string;
}
export interface ReportSection extends SectionText {
    readonly note: string;
    readonly urgent: boolean;
    readonly intro: readonly HTMLElement[];
    readonly items: readonly HTMLElement[];
}
/** A tab of the report that is divided into sections. */
export interface SectionSource {
    readonly kicker: string;
    // False for reports of versions that did not know the subject.
    readonly collected: boolean;
    sections(): readonly ReportSection[];
}
