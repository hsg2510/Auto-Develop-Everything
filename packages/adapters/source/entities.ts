import type { FactOf } from '@ade/contracts';
import { factId } from './pages.js';
import { safeText } from './secrets.js';

type Entity = FactOf<'entity'>;
type Field = Entity['fields'][number];
export type Effect = FactOf<'endpoint'>['effects'][number];
interface Draft {
    readonly name: string;
    readonly index: number;
    readonly fields: Field[];
}

const identifier = String.raw`(?:["'\x60[]?[\w$]+["'\x60\]]?\.)?["'\x60[]?([\w$]+)["'\x60\]]?`;
/** Blanks out comments, so that positions stay the same. */
function withoutComments(sql: string): string {
    return sql.replaceAll(/--[^\n]*|\/\*[\s\S]*?\*\//gu, (text) => text.replaceAll(/[^\n]/gu, ' '));
}
/** Splits at commas that are not inside of parentheses or quotes. */
function parts(text: string): readonly string[] {
    const found: string[] = [];
    let depth = 0;
    let quote = false;
    let current = '';
    for (const char of text) {
        if (char === "'") quote = !quote;
        if (!quote && char === '(') depth++;
        if (!quote && char === ')') depth--;
        if (!quote && depth === 0 && char === ',') {
            found.push(current);
            current = '';
        } else current += char;
    }
    return [...found, current].map((part) => part.trim()).filter((part) => part !== '');
}
function bodyAt(sql: string, start: number): string {
    let depth = 0;
    for (let index = start; index < sql.length; index++) {
        if (sql[index] === '(') depth++;
        if (sql[index] === ')' && --depth === 0) return sql.slice(start + 1, index);
    }
    return '';
}
const constraint =
    /^(?:constraint\s+\S+\s+)?(primary\s+key|unique|foreign\s+key|check|exclude)\b/iu;
function column(text: string): Field | undefined {
    const match = new RegExp(String.raw`^${identifier}\s*(.*)$`, 'su').exec(text);
    const [, name, rest = ''] = match ?? [];
    if (name === undefined) return undefined;
    const type =
        /^(?:[a-z_]+(?:\s+(?:precision|varying|with(?:out)?\s+time\s+zone))?)(?:\s*\([^)]*\))?/iu.exec(
            rest
        )?.[0] ?? '';
    const key = /\bprimary\s+key\b/iu.test(rest);
    const refers = new RegExp(String.raw`\breferences\s+${identifier}`, 'iu').exec(rest)?.[1];
    return {
        name: safeText(name),
        type: safeText(type.replaceAll(/\s+/gu, ' ')).toLowerCase() || 'unknown',
        required: key || /\bnot\s+null\b/iu.test(rest),
        unique: key || /\bunique\b/iu.test(rest),
        refers: refers ?? null,
    };
}
function change(fields: Field[], names: readonly string[], patch: Partial<Field>): void {
    for (const [index, field] of fields.entries())
        if (names.includes(field.name)) fields[index] = { ...field, ...patch };
}
/** Rules that stand below the columns and speak about several of them. */
function constrain(fields: Field[], text: string): void {
    const kind = constraint.exec(text)?.[1]?.toLowerCase() ?? '';
    const list = /\(([^)]*)\)/u.exec(text)?.[1] ?? '';
    const names = parts(list).map((name) => name.replaceAll(/["'[\]\u0060]/gu, ''));
    if (kind.startsWith('primary')) change(fields, names, { required: true });
    if (names.length === 1 && /^(?:primary|unique)/u.test(kind))
        change(fields, names, { unique: true });
    const refers = new RegExp(String.raw`\breferences\s+${identifier}`, 'iu').exec(text)?.[1];
    if (refers !== undefined) change(fields, names, { refers });
}
/** Tables of `CREATE TABLE`, with columns that later statements add. */
export function tablesOf(source: string): readonly Draft[] {
    const sql = withoutComments(source);
    const tables = new Map<string, Draft>();
    const create = new RegExp(
        String.raw`\bcreate\s+table\s+(?:if\s+not\s+exists\s+)?${identifier}\s*(?=\()`,
        'giu'
    );
    for (const match of sql.matchAll(create)) {
        const [whole, name = ''] = match;
        const fields: Field[] = [];
        const lines = parts(bodyAt(sql, match.index + whole.length));
        for (const line of lines)
            if (!constraint.test(line)) fields.push(...[column(line)].flatMap((f) => f ?? []));
        for (const line of lines) if (constraint.test(line)) constrain(fields, line);
        tables.set(name, { name, index: match.index, fields });
    }
    const alter = new RegExp(
        String.raw`\balter\s+table\s+(?:only\s+)?${identifier}\s+add\s+(?:column\s+)?([^;]+)`,
        'giu'
    );
    for (const [, name = '', text = ''] of sql.matchAll(alter)) {
        const table = tables.get(name);
        if (table && constraint.test(text)) constrain(table.fields, text);
        else if (table) table.fields.push(...[column(text)].flatMap((field) => field ?? []));
    }
    return [...tables.values()];
}
const scalar = /^(?:String|Int|BigInt|Float|Decimal|Boolean|DateTime|Json|Bytes)$/u;
/** Models of a Prisma schema. Lists and objects of other models are no fields of their own. */
export function modelsOf(source: string): readonly Draft[] {
    const text = source.replaceAll(/\/\/[^\n]*/gu, (line) => ' '.repeat(line.length));
    const names = new Set([...text.matchAll(/\bmodel\s+(\w+)\s*\{/gu)].map(([, name]) => name));
    return [...text.matchAll(/\bmodel\s+(\w+)\s*\{([^}]*)\}/gu)].map((match) => {
        const [, name = '', body = ''] = match;
        const refers = new Map<string, string>();
        const lines = body.split('\n').map((line) => line.trim());
        for (const line of lines) {
            const [, type = ''] = /^\w+\s+(\w+)/u.exec(line) ?? [];
            const keys = /@relation\([^)]*fields:\s*\[([^\]]*)\]/u.exec(line)?.[1] ?? '';
            for (const key of keys.split(',')) if (key.trim() !== '') refers.set(key.trim(), type);
        }
        const fields = lines.flatMap((line): Field[] => {
            const [, field, type = '', mark = ''] = /^(\w+)\s+(\w+)(\?|\[\])?/u.exec(line) ?? [];
            if (field === undefined || names.has(type) || (mark === '[]' && !scalar.test(type)))
                return [];
            return [
                {
                    name: field,
                    type,
                    required: mark !== '?',
                    unique: /@(?:id|unique)\b/u.test(line),
                    refers: refers.get(field) ?? null,
                },
            ];
        });
        return { name, index: match.index, fields };
    });
}
export function entityFacts(
    drafts: readonly Draft[],
    file: string,
    text: string,
    from = 0
): readonly Entity[] {
    return drafts.map(({ name, index, fields }) => ({
        id: factId(['entity', file, name]),
        kind: 'entity',
        place: { file, line: text.slice(0, from + index).split('\n').length, symbol: name },
        name,
        fields,
    }));
}

const statements: readonly (readonly [RegExp, Effect['effect']])[] = [
    [
        new RegExp(String.raw`\b(?:insert(?:\s+or\s+\w+)?|replace)\s+into\s+${identifier}`, 'giu'),
        'create',
    ],
    [
        new RegExp(
            String.raw`\bupdate\s+(?:or\s+\w+\s+)?${identifier}\s+(?:as\s+\w+\s+)?set\b`,
            'giu'
        ),
        'update',
    ],
    [new RegExp(String.raw`\bdelete\s+from\s+${identifier}`, 'giu'), 'delete'],
];
const reading = new RegExp(String.raw`\b(?:from|join)\s+${identifier}`, 'giu');
export function isSql(text: string): boolean {
    return /^\s*(?:with\b[\s\S]*\b(?:select|insert|update|delete)\b|select\b[\s\S]*\bfrom\b|insert\s+(?:or\s+\w+\s+)?into\b|replace\s+into\b|update\b[\s\S]*\bset\b|delete\s+from\b)/iu.test(
        text
    );
}
/** What a statement does to which tables. */
export function effectsOf(sql: string): readonly Effect[] {
    const text = withoutComments(sql);
    const changes = statements.flatMap(([pattern, effect]) =>
        [...text.matchAll(pattern)].map(([, entity = '']): Effect => ({ entity, effect }))
    );
    // `DELETE FROM` names the table that it changes.
    const rest = text.replaceAll(/\bdelete\s+from\s+\S+/giu, ' ');
    const reads = [...rest.matchAll(reading)].map(
        ([, entity = '']): Effect => ({ entity, effect: 'read' })
    );
    return [...changes, ...reads];
}
