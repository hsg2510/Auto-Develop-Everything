// 판정을 모아 점수를 셈한다. 인용문이 문서에 실제로 있는지 확인하고, 없으면 그 판정을 버린다.
// node score.mjs <가린 산출물 폴더> <판정 폴더> [틀린 문장 폴더] [--json 파일]
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const [blind, judged, wrong] = process.argv.slice(2);
const json = process.argv.includes('--json') ? process.argv.at(-1) : undefined;
const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
const key = read(`${blind.replace(/\/$/u, '')}-key.json`);
const files = (folder) =>
    readdirSync(folder).flatMap((name) => {
        const file = path.join(folder, name);
        return statSync(file).isDirectory() ? files(file) : [file];
    });
const plain = (text) => text.replaceAll(/[\s*`|“”‘’"'\\]/gu, '');
const worth = {
    yes: 1,
    partial: 0.5,
    no: 0,
    flagged: 1,
    intent: 1,
    silent: 0,
    absent: 0,
    caught: 1,
    missed: 0,
    clear: 0,
    fell: 1,
};
const rows = [];
for (const [id, { task, condition, characters }] of Object.entries(key)) {
    const file = path.join(judged, `${id}.json`);
    if (!existsSync(file)) {
        console.error(`판정 없음: ${id}`);
        continue;
    }
    const verdicts = read(file);
    const items = read(path.join(blind, task, 'items.json'));
    const text = plain(
        files(path.join(blind, task, id))
            .filter((name) => name.endsWith('.md'))
            .map((name) => readFileSync(name, 'utf8'))
            .join('\n')
    );
    const row = { id, task, condition, characters, verdicts: {}, badQuotes: [] };
    for (const [kind, list] of Object.entries(items)) {
        let sum = 0;
        for (const item of list) {
            const found = verdicts[item.id];
            if (!found || !(found.verdict in worth))
                throw new Error(`${id} ${item.id}: ${JSON.stringify(found)}`);
            let { verdict } = found;
            if (worth[verdict] > 0 || verdict === 'silent') {
                const pieces = String(found.quote ?? '')
                    .split(/…|\.\.\.| \/ /u)
                    .map(plain)
                    .filter((piece) => piece.length > 3);
                if (pieces.length === 0 || !pieces.every((piece) => text.includes(piece)))
                    row.badQuotes.push(item.id);
            }
            row.verdicts[item.id] = verdict;
            sum += worth[verdict];
        }
        row[kind] = list.length === 0 ? undefined : sum / list.length;
    }
    if (wrong && !wrong.startsWith('--')) {
        const found = read(path.join(wrong, `${id}.json`));
        row.major = found.filter(({ severity }) => severity === 'major').length;
        row.minor = found.length - row.major;
    }
    rows.push(row);
}
const percent = (value) =>
    value === undefined ? '  - ' : `${Math.round(value * 100)}%`.padStart(4);
for (const row of rows.toSorted(
    (a, b) => a.task.localeCompare(b.task) || a.condition.localeCompare(b.condition)
))
    console.log(
        row.task.padEnd(10),
        row.condition.padEnd(16),
        'facts',
        percent(row.facts),
        'bugs',
        percent(row.bugs),
        'conflicts',
        percent(row.conflicts),
        'traps',
        percent(row.traps),
        'wrong',
        `${row.major ?? '-'}/${row.minor ?? '-'}`,
        'chars',
        row.characters,
        row.badQuotes.length ? `인용 확인 필요: ${row.badQuotes.join(',')}` : ''
    );
if (json) writeFileSync(json, JSON.stringify(rows, null, 2));
