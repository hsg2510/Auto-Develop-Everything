import type { FieldRule } from '@ade/contracts';
import type { Complain } from './front.js';
import { readable, type Section } from './markdown.js';
import { short } from './text.js';

const columns = ['입력', '종류', '필수', '허용', '거부할 때'];
const answers: ReadonlyMap<string, boolean> = new Map([
    ['예', true],
    ['아니요', false],
    ['아니오', false],
]);

function cellsOf(row: string): readonly string[] {
    const inner = row
        .trim()
        .replace(/^\|/u, '')
        .replace(/(?<!\\)\|$/u, '');
    return inner.split(/(?<!\\)\|/u).map((cell) => readable(cell.replaceAll(String.raw`\|`, '|')));
}
function readRow(cells: readonly string[], line: number, complain: Complain): readonly FieldRule[] {
    const [name = '', kind = '', answer = '', accepts = '', rejects = ''] = cells;
    if (cells.length !== columns.length) {
        complain(line, `입력 규칙의 표는 열이 다섯 개입니다: ${columns.join(', ')}.`);
        return [];
    }
    const required = answers.get(answer);
    if (name === '') complain(line, '입력 이름을 화면에 보이는 그대로 적으세요.');
    if (required === undefined)
        complain(line, `‘필수’에는 예나 아니요를 적으세요. 지금 값: ‘${short(answer)}’`);
    return required === undefined ? [] : [{ name, kind, required, accepts, rejects }];
}
export function readFieldRules(
    { lines, number }: Section,
    complain: Complain
): readonly FieldRule[] {
    const [head, rule, ...rows] = lines.filter(({ text }) => text.trim() !== '');
    const named = head !== undefined && cellsOf(head.text).join('|') === columns.join('|');
    const ruled = rule !== undefined && cellsOf(rule.text).every((cell) => /^:?-+:?$/u.test(cell));
    if (!named || !ruled) {
        complain(head?.number ?? number, `입력 규칙은 열이 ${columns.join(', ')}인 표로 적으세요.`);
        return [];
    }
    return rows.flatMap((row) => readRow(cellsOf(row.text), row.number, complain));
}
