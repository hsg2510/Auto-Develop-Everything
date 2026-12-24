// 가린 명세서마다 버그를 심은 앱과 QA agent의 폴더를 만든다.
// node stage.mjs <가린 산출물 폴더> <QA 폴더> <첫 포트> <심을 버그 번호,...> [문서 없는 조건도 넣기: --none]
import { execFileSync } from 'node:child_process';
import {
    cpSync,
    existsSync,
    mkdirSync,
    readdirSync,
    readFileSync,
    symlinkSync,
    writeFileSync,
} from 'node:fs';
import path from 'node:path';

const here = import.meta.dirname;
const [blind, out, first, bugs, none] = process.argv.slice(2);
const list = [];
let port = Number(first);
for (const task of readdirSync(blind)) {
    const app = path.resolve(out, 'apps', task);
    if (!existsSync(app))
        execFileSync('node', [path.join(here, 'materialize.mjs'), task, app, bugs]);
    const ids = readdirSync(path.join(blind, task)).filter((name) => name !== 'items.json');
    if (none) ids.push(`${task}-none`);
    for (const id of ids) {
        const desk = path.resolve(out, 'desks', id);
        mkdirSync(path.join(desk, 'node_modules/@playwright'), { recursive: true });
        mkdirSync(path.join(desk, '.tmp'));
        symlinkSync(
            path.resolve(here, '../../../node_modules/@playwright/test'),
            path.join(desk, 'node_modules/@playwright/test')
        );
        const bare = id.endsWith('-none');
        if (bare) cpSync(path.join(app, 'README.md'), path.join(desk, 'docs/README.md'));
        else cpSync(path.join(blind, task, id), path.join(desk, 'docs'), { recursive: true });
        const note = bare ? '이번에는 앱의 소개만 있다. 화면의 안내와 상식으로 판단한다.' : '';
        writeFileSync(
            path.join(desk, 'qa.md'),
            readFileSync(path.join(here, '../qa.md'), 'utf8')
                .replaceAll('{{url}}', `http://127.0.0.1:${port}`)
                .replaceAll('{{control}}', `http://127.0.0.1:${port + 1000}`)
                .replace(' {{none}}', note && ` ${note}`)
                .replace('너는 웹 앱을 QA한다.', `작업 폴더: ${desk}\n\n너는 웹 앱을 QA한다.`)
        );
        list.push({ id, app, port });
        port += 1;
    }
}
writeFileSync(path.join(out, 'servers.json'), JSON.stringify(list, null, 2));
console.log(list.map(({ id, port: at }) => `${id} ${at}`).join('\n'));
