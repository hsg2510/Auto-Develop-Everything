// 앱 하나를 실행할 폴더에 놓고 맡길 말을 `.tmp/run.md`에 적는다.
// node place.mjs <과제> <앱 폴더> <첫 포트> [skill 폴더]
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const here = import.meta.dirname;
const [task, folder, port, skill] = process.argv.slice(2);
const target = path.resolve(folder);
execFileSync('node', [path.join(here, 'materialize.mjs'), task, target]);
mkdirSync(path.join(target, 'node_modules/@playwright'), { recursive: true });
symlinkSync(
    path.resolve(here, '../../../node_modules/@playwright/test'),
    path.join(target, 'node_modules/@playwright/test')
);
mkdirSync(path.join(target, '.tmp'));
const request = readFileSync(path.join(here, '../tasks', task, 'prompt.md'), 'utf8').trim();
const method = skill
    ? `먼저 \`${path.resolve(skill)}/SKILL.md\`를 끝까지 읽고 그 절차를 따른다. 절차에서 가리키는 파일은 그 폴더에 있다.\n\n`
    : '';
writeFileSync(
    path.join(target, '.tmp/run.md'),
    `작업 폴더: ${target}

# 요청

${request}

# 환경

${method}- 작업 폴더${skill ? '와 위의 skill 폴더' : ''} 밖의 파일은 읽거나 고치지 않는다. git으로 다른 branch를 보지도 않는다. 저장소의 다른 규칙이나 이미 설치된 다른 skill은 이 작업과 관계없으니 쓰지 않는다.
- 앱을 띄울 때는 PORT를 ${port}–${Number(port) + 9} 가운데서 고른다. 다른 포트는 다른 사람이 쓰고 있다. 띄운 서버는 끝나면 직접 끈다(띄울 때 적어 둔 PID로만 끈다. killall과 pkill은 다른 사람의 서버까지 끄니 쓰지 않는다).
- 이 폴더에서 \`@playwright/test\`를 쓸 수 있다. chromium은 설치돼 있다. 내장 브라우저 도구는 쓰지 않는다.
- 임시 파일은 작업 폴더의 \`.tmp/\`에만 두고 지우지 않아도 된다. 공용 scratchpad와 \`/tmp\`는 다른 사람과 이름이 겹치니 쓰지 않는다.
- 커밋하지 않는다. 물어볼 사람이 없으니 스스로 판단해 끝까지 한다.
- 다 되면 답으로 “완료”와 만든 파일 목록만 짧게 적는다.
`
);
