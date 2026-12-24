// 보고서 판정을 조건별로 모은다. 같은 버그를 여러 번 적은 것은 한 번만 센다.
// node tally.mjs <모은 폴더> <판정 폴더> <명세서 열쇠.json> [--json 파일]
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const [reports, judged, keyFile] = process.argv.slice(2);
const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
const specs = read(keyFile);
const rows = Object.entries(read(`${reports.replace(/\/$/u, '')}-key.json`)).map(
    ([name, { id, task, count }]) => {
        const answers = read(path.join(reports, task, 'answers.json')).map((one) => one.id);
        const verdicts = read(path.join(judged, task, `${name}.json`));
        if (verdicts.length !== count)
            throw new Error(`${name}: 보고 ${count}건, 판정 ${verdicts.length}건`);
        const all = verdicts.flatMap(({ is }) => is);
        for (const is of all)
            if (!['real', 'false', ...answers].includes(is)) throw new Error(`${name}: ${is}`);
        const found = [...new Set(all.filter((is) => answers.includes(is)))].toSorted();
        const wrong = verdicts.filter(({ is }) => is === 'false');
        return {
            name,
            id,
            task,
            condition: specs[id]?.condition ?? 'none',
            count,
            found,
            total: answers.length,
            planted: found.filter((is) => is.startsWith('B')).length,
            old: found.filter((is) => is.startsWith('C')).length,
            real: all.filter((is) => is === 'real').length,
            wrong: wrong.length,
            bySpec: wrong.filter(({ cause }) => cause === 'spec').length,
        };
    }
);
for (const row of rows.toSorted(
    (a, b) => a.task.localeCompare(b.task) || a.condition.localeCompare(b.condition)
))
    console.log(
        row.task.padEnd(10),
        row.condition.padEnd(16),
        `찾음 ${row.planted}+${row.old}/${row.total}`.padEnd(14),
        `그 밖의 진짜 ${row.real}`,
        `오탐 ${row.wrong}(명세 탓 ${row.bySpec})`,
        row.found.join(',')
    );
if (process.argv.includes('--json'))
    writeFileSync(process.argv.at(-1), JSON.stringify(rows, null, 2));
