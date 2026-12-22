import type { ActionSpec } from '@ade/contracts';

const record = /^(row|tr|li|listitem|article)(?: |$)/iu;
// Roles and elements that open a region. Anything else after a separator belongs to a label.
const region =
    /^(?:alertdialog|application|article|aside|banner|complementary|contentinfo|dialog|feed|fieldset|figure|footer|form|frame|grid|group|header|li|list|listitem|main|menu|menubar|nav|navigation|radiogroup|region|row|rowgroup|search|section|table|tablist|tabpanel|toolbar|tr|tree|treeitem)(?: |$)/iu;

/** Position of a control inside a repeated record, such as one row of a list. */
export interface RecordPlace {
    /** Context without the label of any record, equal for every row of the same list. */
    readonly context: string;
    /** Text naming the innermost record. Empty when the page gives none. */
    readonly label: string;
}

export function recordPlace(context: string): RecordPlace | undefined {
    const kept: string[] = [];
    let label: string[] | undefined;
    let inside = false;
    for (const part of context.split(' / ')) {
        const role = record.exec(part)?.[1];
        if (role !== undefined) {
            kept.push(role);
            label = [part.slice(role.length)];
            inside = true;
        } else if (inside && !region.test(part)) label?.push(part);
        else {
            kept.push(part);
            inside = false;
        }
    }
    if (label === undefined) return undefined;
    const name = label.join(' / ').trim();
    // Masked labels are equal for different records and therefore name none of them.
    return { context: kept.join(' / '), label: name === '[private]' ? '' : name };
}

/**
 * A link like "Open" leads to another address in every row, so its address belongs to the
 * record. A link named after its row is a destination of its own, e.g. an item of a menu.
 */
export function addressesRecord(action: ActionSpec, place: RecordPlace | undefined): boolean {
    return (
        place !== undefined &&
        place.label !== '' &&
        action.href !== undefined &&
        !place.label.includes(action.name) &&
        !action.name.includes(place.label)
    );
}
