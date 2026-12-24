// 조건마다 이력이 없는 worktree를 하나씩 만들고 과제의 앱과 skill 하나만 넣는다.
// node arrange.mjs <조건,...> <첫 포트>      조건은 skill 이름이거나 baseline이다.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const here = import.meta.dirname;
const repository = path.resolve(here, '../../..');
const tasks = ['approval', 'bookstore', 'clinic', 'library', 'workshop'];
const run = (at, command, ...args) =>
    execFileSync(command, args, {
        cwd: at,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'inherit'],
    });
let port = Number(process.argv[3]);
for (const name of process.argv[2].split(',')) {
    // 세션의 파일 도구가 쓸 수 있는 곳이어야 해서 이 저장소 폴더 안에 둔다.
    const place = path.join(repository, '.runs', name);
    if (!existsSync(place)) {
        run(
            repository,
            'git',
            'worktree',
            'add',
            '--quiet',
            '--orphan',
            '-b',
            `eval/${name}`,
            place
        );
        if (name !== 'baseline') {
            cpSync(path.join(here, '../skills', name), path.join(place, '.agents/skills', name), {
                recursive: true,
            });
            mkdirSync(path.join(place, '.claude/skills'), { recursive: true });
            symlinkSync(`../../.agents/skills/${name}`, path.join(place, '.claude/skills', name));
        }
        writeFileSync(path.join(place, '.gitignore'), 'node_modules\n.tmp\n/tasks/library/.git\n');
    }
    for (const task of tasks) {
        const skill = name === 'baseline' ? [] : [path.join(place, '.agents/skills', name)];
        run(
            here,
            'node',
            path.join(here, 'place.mjs'),
            task,
            path.join(place, 'tasks', task),
            String(port),
            ...skill
        );
        port += 10;
    }
    console.log(place);
}
