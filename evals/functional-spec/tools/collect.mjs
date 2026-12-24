// QA 보고서를 무작위 이름으로 모으고, 그 앱에 있는 버그의 목록을 함께 둔다.
// node collect.mjs <QA 폴더> <모을 폴더> <심은 버그 번호,...>
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [qa, out, bugs] = process.argv.slice(2);
const key = {};
for (const { id } of JSON.parse(readFileSync(path.join(qa, 'servers.json'), 'utf8'))) {
    const [task] = id.split('-');
    const from = path.join(qa, 'desks', id, 'report.json');
    if (!existsSync(from)) {
        console.error(`보고서 없음: ${id}`);
        continue;
    }
    const report = JSON.parse(readFileSync(from, 'utf8'));
    const name = `${task}-${randomBytes(3).toString('hex')}`;
    key[name] = { id, task, count: report.length };
    mkdirSync(path.join(out, task), { recursive: true });
    writeFileSync(path.join(out, task, `${name}.json`), JSON.stringify(report, null, 4));
    const { default: oracle } = await import(
        pathToFileURL(path.resolve(import.meta.dirname, '../tasks', task, 'oracle.mjs')).href
    );
    const planted = bugs.split(',').map((number) => {
        const { what, file, find, put } = oracle.mutants[Number(number) - 1];
        return { id: `B${number}`, text: what, where: `${file}: ${find} → ${put || '(지움)'}` };
    });
    const old = oracle.conflicts.map((text, index) => ({ id: `C${index + 1}`, text }));
    writeFileSync(
        path.join(out, task, 'answers.json'),
        JSON.stringify([...planted, ...old], null, 4)
    );
}
writeFileSync(`${out.replace(/\/$/u, '')}-key.json`, JSON.stringify(key, null, 4));
console.log(
    Object.entries(key)
        .map(([name, { count }]) => `${name} ${count}`)
        .join('\n')
);
