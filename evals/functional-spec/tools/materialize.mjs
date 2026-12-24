// 과제의 앱을 폴더에 만든다. 정답표는 복사하지 않는다.
// node materialize.mjs <과제> <폴더> [심을 버그 번호,...]
import { execFileSync } from 'node:child_process';
import { cp, mkdir, readdir, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const here = import.meta.dirname;
const repository = path.resolve(here, '../../..');
const [task, folder, bugs = ''] = process.argv.slice(2);
if (!task || !folder) throw new Error('usage: materialize.mjs <task> <folder> [bugs]');
const target = path.resolve(folder);
const source = path.join(here, '../tasks', task);
const { default: oracle } = await import(pathToFileURL(path.join(source, 'oracle.mjs')).href);

function git(at, ...args) {
    const settings = ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', '-c', 'init.defaultBranch=main'];
    return execFileSync('git', [...settings, ...args], { cwd: at, encoding: 'utf8' }).trim();
}
async function library() {
    git(target, 'init', '--quiet');
    for (const step of (await readdir(path.join(source, 'steps'))).toSorted()) {
        const from = path.join(source, 'steps', step);
        await cp(path.join(from, 'files'), target, { recursive: true });
        git(target, 'add', '--all');
        git(target, 'commit', '--quiet', '--message', (await readFile(path.join(from, 'message.txt'), 'utf8')).trim());
        if (step !== '01-base') continue;
        // 명세에 적을 기준 커밋은 커밋한 뒤에야 알 수 있다.
        const readme = path.join(target, 'docs/functional-spec/README.md');
        const text = await readFile(readme, 'utf8');
        await writeFile(readme, text.replace('{{base}}', git(target, 'rev-parse', '--short=10', 'HEAD')));
        git(target, 'commit', '--quiet', '--all', '--message', '기능명세서에 기준 커밋을 적는다');
    }
}
async function workshop() {
    const app = path.join(repository, 'benchmarks/fixture-source/app');
    await cp(app, target, { recursive: true });
    for (const entry of await readdir(target, { recursive: true }))
        if (entry.endsWith('.txt')) await rename(path.join(target, entry), path.join(target, entry.slice(0, -4)));
    const page = (title, route) =>
        `import { Route } from '../../src/router/index.js';\n\n// 끝난 행사라 화면에서 뺐다.\nexport function Page() {\n    return (\n        <>\n            <h1>${title}</h1>\n            <button>참여하기</button>\n        </>\n    );\n}\nexport const route = <Route path="${route}" element={<Page />} />;\n`;
    await mkdir(path.join(target, 'archive/2024'), { recursive: true });
    await writeFile(path.join(target, 'archive/2024/auction-page.tsx'), page('공구 경매', '/auction'));
    await writeFile(path.join(target, 'archive/2024/partner-page.tsx'), page('협력사 창고', '/partner'));
    const readme = path.join(target, 'README.md');
    const note = "- 만들어 둔 것을 바로 띄우려면 `node release/start.mjs`를 씁니다. 주소는 `http://127.0.0.1:4350`이고 `PORT`로 바꿉니다. 회원은 `WORKSHOP_MEMBER`(`M-014`, `S-002`, `S-001`)로, 켤 설정은 `WORKSHOP_FLAGS`로 고릅니다.\n";
    await writeFile(readme, (await readFile(readme, 'utf8')) + note);
}
/** 화면을 만들고 서버를 한 파일로 묶어 `release`에 둔다. */
async function release() {
    const modules = path.join(repository, 'benchmarks/fixture-source/node_modules');
    const { build } = await import(pathToFileURL(path.join(modules, 'vite/dist/node/index.js')).href);
    const link = path.join(target, 'node_modules');
    await symlink(modules, link);
    const quiet = { root: target, configFile: false, logLevel: 'silent' };
    await build({ ...quiet, build: { outDir: 'release/public', emptyOutDir: true } });
    await build({ ...quiet, build: { ssr: 'server/index.ts', outDir: 'release/api', rollupOptions: { output: { entryFileNames: 'index.mjs' } } } });
    await rm(link);
    await cp(path.join(target, 'db'), path.join(target, 'release/db'), { recursive: true });
    await cp(path.join(here, 'workshop-start.mjs'), path.join(target, 'release/start.mjs'));
}

await rm(target, { recursive: true, force: true });
await mkdir(target, { recursive: true });
if (task === 'library') await library();
else if (task === 'workshop') await workshop();
else await cp(path.join(source, 'app'), target, { recursive: true });
for (const number of bugs.split(',').filter(Boolean)) {
    const { file, find, put } = oracle.mutants[Number(number) - 1];
    const place = path.join(target, file);
    const parts = (await readFile(place, 'utf8')).split(find);
    if (parts.length !== 2) throw new Error(`버그 ${number}을 심을 곳이 ${parts.length - 1}곳이다: ${file}`);
    await writeFile(place, parts.join(put));
}
if (task === 'workshop') await release();
if (!existsSync(target)) throw new Error('missing');
