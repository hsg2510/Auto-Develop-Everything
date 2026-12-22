import type { ActionSpec, Observation } from '@ade/contracts';

/** Records the agent can prove it created. */
export interface OwnershipView {
    owns(marker: string): boolean;
    markers(): readonly string[];
}

// Korean particles follow a name without a space, so only Latin characters extend a marker.
const marker = /(?<![a-zA-Z\d_-])ade-[a-z]{6}-[a-z\d]{1,6}(?![a-zA-Z\d_-])/gu;
const record = /^(?:row|tr|li|listitem|article)(?: |$)/iu;
// Roles and elements that open a region. Anything else after a separator belongs to a label.
const region =
    /^(?:alertdialog|application|article|aside|banner|complementary|contentinfo|dialog|feed|fieldset|figure|footer|form|frame|grid|group|header|li|list|listitem|main|menu|menubar|nav|navigation|radiogroup|region|row|rowgroup|search|section|table|tablist|tabpanel|toolbar|tr|tree|treeitem)(?: |$)/iu;
// These only arrange the controls of whatever encloses them.
const arrangement =
    /^(?:fieldset|footer|form|group|header|list|menu|menubar|radiogroup|rowgroup|toolbar)(?: |$)/iu;
const dialog = /^(?:alert)?dialog(?: |$)/iu;

/** Labelled regions around a control, innermost first. */
function regionsOf(context: string): readonly string[] {
    const regions: string[] = [];
    for (const part of context.split(' / ')) {
        const last = regions.length - 1;
        if (region.test(part) || last < 0) regions.push(part);
        else regions[last] = [regions[last], part].join(' / ');
    }
    return regions.toReversed();
}
export function inRecord({ context }: ActionSpec): boolean {
    return record.test(regionsOf(context)[0] ?? '');
}

// A text that also names a foreign record leaves the target open.
function proven(texts: readonly string[], ownership: OwnershipView): boolean | undefined {
    const found = texts.flatMap((text) => text.match(marker) ?? []);
    return found.length === 0 ? undefined : found.every((item) => ownership.owns(item));
}
/** Undefined when the closest region with a meaning of its own carries no marker. */
function labelled(regions: readonly string[], ownership: OwnershipView): boolean | undefined {
    for (const text of regions) {
        const result = proven([text], ownership);
        if (result !== undefined || !arrangement.test(text)) return result;
    }
    return undefined;
}

/**
 * Whether something visible proves that a control is about the agent's own record. Texts away from
 * the control only count for `alone`, the one control on the page with its effect: a list can show
 * records without labels that the observation could attach to their controls.
 */
export function ownershipConfirmed(
    action: ActionSpec,
    { dialogs, headings }: Observation,
    ownership: OwnershipView | undefined,
    alone: boolean
): boolean {
    if (ownership === undefined) return false;
    const regions = regionsOf(action.context);
    const near = labelled(regions, ownership);
    if (near !== undefined || inRecord(action)) return near === true;
    if (!alone && !regions.some((part) => dialog.test(part))) return false;
    // An owned heading behind a dialog proves nothing about the dialog.
    const opened = proven(dialogs, ownership);
    if (opened !== undefined || !alone) return opened === true;
    return proven([action.context], ownership) ?? proven(headings, ownership) === true;
}
