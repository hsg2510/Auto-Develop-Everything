// 과제의 앱을 폴더에 만든다. 정답표는 복사하지 않는다.
// node materialize.mjs <과제> <폴더> [심을 버그 번호,...]
import { execFileSync } from 'node:child_process';
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const here = import.meta.dirname;
const [task, folder, bugs = ''] = process.argv.slice(2);
if (!task || !folder) throw new Error('usage: materialize.mjs <task> <folder> [bugs]');
const target = path.resolve(folder);
const source = path.join(here, '../tasks', task);
const { default: oracle } = await import(pathToFileURL(path.join(source, 'oracle.mjs')).href);

function git(at, ...args) {
    const settings = [
        '-c',
        'user.name=Fixture',
        '-c',
        'user.email=fixture@example.test',
        '-c',
        'commit.gpgsign=false',
        '-c',
        'core.hooksPath=/dev/null',
        '-c',
        'init.defaultBranch=main',
    ];
    return execFileSync('git', [...settings, ...args], { cwd: at, encoding: 'utf8' }).trim();
}
async function library() {
    git(target, 'init', '--quiet');
    for (const step of (await readdir(path.join(source, 'steps'))).toSorted()) {
        const from = path.join(source, 'steps', step);
        await cp(path.join(from, 'files'), target, { recursive: true });
        git(target, 'add', '--all');
        git(
            target,
            'commit',
            '--quiet',
            '--message',
            (await readFile(path.join(from, 'message.txt'), 'utf8')).trim()
        );
        if (step !== '01-base') continue;
        // 명세에 적을 기준 커밋은 커밋한 뒤에야 알 수 있다.
        const readme = path.join(target, 'docs/functional-spec/README.md');
        const text = await readFile(readme, 'utf8');
        await writeFile(
            readme,
            text.replace('{{base}}', git(target, 'rev-parse', '--short=10', 'HEAD'))
        );
        git(target, 'commit', '--quiet', '--all', '--message', '기능명세서에 기준 커밋을 적는다');
    }
}
await rm(target, { recursive: true, force: true });
await mkdir(target, { recursive: true });
if (task === 'library') await library();
else await cp(path.join(source, 'app'), target, { recursive: true });
for (const number of bugs.split(',').filter(Boolean)) {
    const { file, find, put } = oracle.mutants[Number(number) - 1];
    const place = path.join(target, file);
    const parts = (await readFile(place, 'utf8')).split(find);
    if (parts.length !== 2)
        throw new Error(`버그 ${number}을 심을 곳이 ${parts.length - 1}곳이다: ${file}`);
    await writeFile(place, parts.join(put));
}
