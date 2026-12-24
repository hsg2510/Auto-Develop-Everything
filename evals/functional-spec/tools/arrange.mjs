// 조건마다 이력이 없는 worktree를 하나씩 만들고 과제의 앱과 skill 하나만 넣는다.
// node arrange.mjs <조건,...>      조건은 skill 이름이거나 baseline이다.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const here = import.meta.dirname;
const repository = path.resolve(here, '../../..');
const tasks = ['approval', 'bookstore', 'clinic', 'library', 'workshop'];
const run = (at, command, ...args) => execFileSync(command, args, { cwd: at, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
for (const name of process.argv[2].split(',')) {
    const place = path.resolve(repository, '..', `eval-${name}`);
    if (existsSync(place)) throw new Error(`이미 있다: ${place}`);
    run(repository, 'git', 'worktree', 'add', '--quiet', '--orphan', '-b', `eval/${name}`, place);
    if (name !== 'baseline') {
        cpSync(path.join(here, '../skills', name), path.join(place, '.agents/skills', name), { recursive: true });
        mkdirSync(path.join(place, '.claude/skills'), { recursive: true });
        symlinkSync(`../../.agents/skills/${name}`, path.join(place, '.claude/skills', name));
    }
    for (const task of tasks) {
        const folder = path.join(place, 'tasks', task);
        run(here, 'node', path.join(here, 'materialize.mjs'), task, folder);
        mkdirSync(path.join(folder, 'node_modules/@playwright'), { recursive: true });
        symlinkSync(path.join(repository, 'node_modules/@playwright/test'), path.join(folder, 'node_modules/@playwright/test'));
    }
    writeFileSync(path.join(place, '.gitignore'), 'node_modules\n.tmp\n/tasks/library/.git\n');
    console.log(place);
}
