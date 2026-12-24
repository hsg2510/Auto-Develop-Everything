// 조건별 산출물을 무작위 이름의 폴더로 옮겨 누가 썼는지 가린다. 채점 항목도 함께 둔다.
// node blind.mjs <결과를 둘 폴더> <과제>=<조건>:<앱 폴더> ...
import { randomBytes } from 'node:crypto';
import {
    cpSync,
    existsSync,
    mkdirSync,
    readdirSync,
    readFileSync,
    statSync,
    writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [out, ...entries] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const keyFile = path.join(out, '..', `${path.basename(out)}-key.json`);
const key = existsSync(keyFile) ? JSON.parse(readFileSync(keyFile, 'utf8')) : {};
const files = (folder) =>
    readdirSync(folder).flatMap((name) => {
        const file = path.join(folder, name);
        return statSync(file).isDirectory() ? files(file) : [file];
    });
for (const entry of entries) {
    const [, task, condition, app] = /^(\w+)=([\w-]+):(.+)$/u.exec(entry);
    const from = path.join(app, 'docs/functional-spec');
    const id = `${task}-${randomBytes(3).toString('hex')}`;
    const to = path.join(out, task, id);
    let characters = 0;
    for (const file of files(from)) {
        // `_`로 시작하는 파일은 작성자용이라 QA agent가 읽지 않는다.
        const relative = path.relative(from, file);
        if (relative.split(path.sep).some((part) => part.startsWith('_'))) continue;
        mkdirSync(path.dirname(path.join(to, relative)), { recursive: true });
        if (!relative.endsWith('.md')) {
            cpSync(file, path.join(to, relative));
            continue;
        }
        const text = readFileSync(file, 'utf8').replaceAll(
            /fspec-(?:inventory|observe|evidence|model|reader)/gu,
            'skill'
        );
        characters += text.length;
        writeFileSync(path.join(to, relative), text);
    }
    key[id] = { task, condition, characters };
    const { default: oracle } = await import(
        pathToFileURL(path.resolve(import.meta.dirname, '../tasks', task, 'oracle.mjs')).href
    );
    const number = (prefix, list) =>
        list.map((text, index) => ({ id: `${prefix}${index + 1}`, text }));
    writeFileSync(
        path.join(out, task, 'items.json'),
        JSON.stringify(
            {
                facts: number('F', oracle.facts),
                conflicts: number('C', oracle.conflicts),
                traps: number('T', oracle.traps),
                bugs: number(
                    'B',
                    oracle.mutants.map(({ what }) => what)
                ),
            },
            null,
            4
        )
    );
}
writeFileSync(keyFile, JSON.stringify(key, null, 4));
console.log(Object.keys(key).length);
