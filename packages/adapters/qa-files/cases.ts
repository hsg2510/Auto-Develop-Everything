import type { Complain } from './front.js';
import type { Line } from './markdown.js';
import { readTable, type Row, type Table } from './table.js';
import { short } from './text.js';

/** In the column of a case: the result is the same for every value. */
const any = '-';
const result = '기대';
type Cells = readonly string[];

function named(head: Cells, cells: Cells): string {
    return head
        .map((name, index) => ({ name, value: cells[index] ?? any }))
        .filter(({ value }) => value !== any)
        .map(({ name, value }) => `${name}: ${value}`)
        .join(', ');
}
function statement(head: Cells, { cells }: Row): string {
    const when = named(head.slice(0, -1), cells);
    const then = cells.at(-1) ?? '';
    return when === '' ? then : `${when} → ${then}`;
}

function matches(cell: string | undefined, value: string): boolean {
    return cell === any || cell === value;
}
function overlap({ cells: one }: Row, { cells: other }: Row): boolean {
    // A row of another length is reported itself and says nothing about the rest.
    if (one.length !== other.length) return false;
    return one.slice(0, -1).every((cell, index) => cell === any || matches(other[index], cell));
}
/** Number of combinations of the values in the given columns. */
function combinations(values: readonly Cells[], open: (column: number) => boolean): number {
    let product = 1;
    for (const [column, { length }] of values.entries()) if (open(column)) product *= length;
    return product;
}
/** Combinations that no row covers. Rows that overlap would be counted twice. */
function gaps(cases: readonly Cells[], values: readonly Cells[]): number {
    let left = combinations(values, () => true);
    for (const cells of cases) left -= combinations(values, (column) => cells[column] === any);
    return left;
}
function firstGap(cases: readonly Cells[], [first, ...rest]: readonly Cells[]): Cells {
    for (const value of first ?? []) {
        const left = cases.filter(([cell]) => matches(cell, value)).map((cells) => cells.slice(1));
        if (gaps(left, rest) > 0) return [value, ...firstGap(left, rest)];
    }
    return [];
}
function warnOfGaps({ head, rows }: Table, line: number, warn: Complain): void {
    const cases = rows.map(({ cells }) => cells.slice(0, -1));
    const values = head.slice(0, -1).map((_, index) => {
        const known = new Set(cases.map((cells) => cells[index] ?? any));
        known.delete(any);
        return known.size === 0 ? [any] : [...known];
    });
    const count = gaps(cases, values);
    if (count === 0) return;
    const example = short(named(head, firstGap(cases, values)), 120);
    const advice =
        '그 경우의 행을 더하세요. 결과가 같으면 칸에 ‘-’를 적고, 일어날 수 없는 경우면 두 열을 하나로 합치세요.';
    warn(line, `결정표에 없는 경우가 ${String(count)}가지 있습니다. 예: ‘${example}’. ${advice}`);
}

function rowProblem(row: Row, { head, rows }: Table): string | undefined {
    const { cells } = row;
    if (cells.length !== head.length)
        return `결정표의 칸을 머리와 같이 ${String(head.length)}개 적으세요.`;
    if (cells.includes('')) return '결정표의 빈 칸을 채우세요. 어떤 값이든 같으면 ‘-’를 적으세요.';
    if (cells.at(-1) === any) return `‘${result}’ 열에는 ‘-’ 대신 결과를 적으세요.`;
    const twin = rows.slice(0, rows.indexOf(row)).find((earlier) => overlap(earlier, row));
    if (twin === undefined) return undefined;
    return `${String(twin.number)}번째 줄과 같은 경우를 다룹니다. 경우마다 한 행만 적으세요.`;
}
/** A hyphen in code is a value of the app and not the sign for any value. */
function marked(table: Table | undefined): Table | undefined {
    const rows = table?.rows.map((row) => ({
        ...row,
        cells: row.cells.map((cell, index) =>
            cell === any && row.written[index] !== any ? `‘${any}’` : cell
        ),
    }));
    return table && rows && { ...table, rows };
}
function isDecision({ head, rows }: Table): boolean {
    return head.length > 1 && !head.includes('') && head.at(-1) === result && rows.length > 0;
}
function isSound(table: Table, complain: Complain): boolean {
    let sound = true;
    for (const row of table.rows) {
        const problem = rowProblem(row, table);
        if (problem === undefined) continue;
        complain(row.number, problem);
        sound = false;
    }
    return sound;
}
/** A decision table: one expectation for each case. Without a usable table there is none. */
export function readCases(
    lines: readonly Line[],
    complain: Complain,
    warn: Complain
): readonly string[] {
    const start = lines[0]?.number ?? 1;
    const second = lines.find(({ number }, index) => number !== start + index);
    if (second !== undefined) {
        complain(
            second.number,
            '결정표는 조건마다 하나만, 행 사이에 빈 줄이나 주석 없이 적으세요. 다른 표는 새 조건으로 옮기세요.'
        );
        return [];
    }
    const table = marked(readTable(lines));
    if (!table || !isDecision(table)) {
        complain(
            start,
            `결정표는 ‘| 경우 | ${result} |’처럼 마지막 열이 ‘${result}’인 표로 적으세요.`
        );
        return [];
    }
    if (!isSound(table, complain)) return [];
    warnOfGaps(table, start, warn);
    return table.rows.map((row) => statement(table.head, row));
}
