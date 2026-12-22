import { reportSchema, type ReportView } from '@ade/contracts';

export const hostile = '</script><img src=x onerror="document.title=\'owned\'">\u2028\u2029&lt;';

type Path = readonly string[];
function* leaves(value: unknown, path: Path = []): Generator<Path> {
    if (typeof value === 'string') yield path;
    else if (typeof value === 'object' && value !== null)
        for (const [key, item] of Object.entries(value)) yield* leaves(item, [...path, key]);
}
function append(value: unknown, path: Path): unknown {
    const [head, ...rest] = path;
    if (head === undefined) return String(value) + hostile;
    if (Array.isArray(value))
        return value.map((item: unknown, i) => (String(i) === head ? append(item, rest) : item));
    if (typeof value !== 'object' || value === null) throw new Error('Invalid path');
    return Object.fromEntries(
        Object.entries(value).map(([key, item]: [string, unknown]) => [
            key,
            key === head ? append(item, rest) : item,
        ])
    );
}

/**
 * Adds markup to every string that the contract accepts as free text. Fields added to the
 * contract later are covered without listing them here.
 */
export function poison(view: ReportView): { view: ReportView; fields: number } {
    let result = view;
    let fields = 0;
    for (const path of leaves(view)) {
        // Evidence paths are checked links, not text.
        if (path[0] === 'evidence' && path.at(-1) === 'path') continue;
        const parsed = reportSchema.safeParse(append(result, path));
        if (!parsed.success) continue;
        result = parsed.data;
        fields++;
    }
    return { view: result, fields };
}
