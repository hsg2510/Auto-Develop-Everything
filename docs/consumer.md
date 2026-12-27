# 다른 프로젝트에서 ADE 사용하기

Node.js 24.22.1 이상과 npm을 준비합니다. 대상 프로젝트에 배포 파일을 복사하고 그 프로젝트의 루트에서 실행합니다. 팀이나 CI도 설치하려면 배포 파일을 같은 상대 경로에 둡니다.

```sh
npm install --save-dev ./auto-develop-everything-0.5.0.tgz
npx ade init
npx ade qa check
```

## 초기화 결과

`ade init`은 현재 폴더에만 설치합니다. 기존 지침은 유지하고 ADE 절차를 끝에 한 번 추가합니다. 설치 후 프로젝트에서 새 세션을 열어 Codex에서는 `$ade-develop`, Claude Code에서는 `/ade-develop`으로 직접 호출할 수도 있습니다.

| 도구        | 프로젝트 지침 | 스킬                                  |
| ----------- | ------------- | ------------------------------------- |
| Codex       | `AGENTS.md`   | `.agents/skills/ade-develop/SKILL.md` |
| Claude Code | `CLAUDE.md`   | `.claude/skills/ade-develop/SKILL.md` |

두 스킬에 예시 지도, 명세 작성법, 품질 검토 기준, QA 절차와 템플릿을 함께 설치합니다. 팀에서 공유하려면 생성된 지침, 두 스킬 폴더와 `docs/specs/_template.md`를 버전 관리에 포함하세요. 초기화는 전역 설정, 인증 정보와 QA 기록을 변경하지 않습니다. AI를 호출하거나 테스트를 실행하지는 않습니다.

Claude Code는 기본적으로 `CLAUDE.md`가 있으면 `AGENTS.md`를 읽지 않습니다. 기존 지침이 `AGENTS.md`에만 있으면 새로 만드는 `CLAUDE.md`의 첫 줄에 `@AGENTS.md`를 넣어 함께 읽게 합니다. 기존 `CLAUDE.md`나 `.claude/CLAUDE.md`가 있는 프로젝트에는 넣지 않습니다. 이전 버전의 ADE로 초기화해 `CLAUDE.md`가 이미 있다면 `@AGENTS.md`를 직접 추가하세요.

결과 JSON에서 생성한 파일은 `created`, 안내를 추가한 파일은 `updated`, 같은 파일은 `unchanged`로 확인합니다. 자동 갱신 대상 외의 기존 스킬 또는 템플릿 내용이 다르거나 설치 경로에 심볼릭 링크가 있으면 쓰기 전에 중단합니다. 파일을 비교해 충돌을 해결한 뒤 다시 실행하세요. 쓰기 중 권한 오류가 나면 일부 파일은 남을 수 있으며 권한 복구 후 재실행하면 이어서 설치합니다.

## 개발 절차와 코드 지도

1. 예시 지도로 동작을 정하고 `docs/specs/`에 인수 조건을 작성합니다.
2. IOD로 인터페이스를 설계합니다. 새 기능은 전체 설계, 공개 계약 변경은 변경 설계, 내부 수정은 계약 유지 확인을 거칩니다. 스킬의 `assets/design-template.md`와 `references/gof.md`를 사용해 GoF 후보와 선택 근거를 기록하고 구현 진입 조건을 확인합니다.
3. 계약을 검증하는 테스트를 먼저 작성하고 구현합니다.
4. 품질 검사와 리팩토링 후 테스트를 실행합니다.
5. 승인된 일회용 환경에서 QA를 진행합니다.
6. 버그를 회귀 테스트로 남기고 재검증합니다.
7. 검사와 테스트가 끝나면 `npx ade code-map`으로 명세, 구현 파일과 테스트를 연결하는 `docs/code-map.html`을 갱신합니다. 프로젝트에 전용 지도 생성기가 있으면 그 절차를 유지합니다.

기본 지도 생성은 AI를 사용하지 않습니다. `npx ade code-map --ai`는 기능 제목과 인수 조건 제목만 선택한 공급자에 보내 설명을 추가합니다. QA 판정이 준비되지 않았거나 설명 생성이 실패하면 기존 지도를 보존합니다. 테스트 제목 대조만으로 실행 결과를 보장할 수 없으므로 프로젝트 테스트를 별도로 실행하세요.

AI 공급자는 `--provider claude` 또는 `--provider codex`, 환경 변수 `ADE_AI_PROVIDER`, 기본값 Claude 순으로 정합니다. 실패하더라도 다른 공급자로 바꾸지 않습니다. AI QA 중단이나 누락이 있으면 보고서와 실패 종료 코드를 확인하세요.

기존 프로젝트에서도 새 패키지를 설치하고 `npx ade init`을 실행합니다. 수정하지 않은 0.4.0 배포 스킬은 자동 갱신됩니다. 사용자 수정본과 충돌하면 파일을 비교한 후 합쳐야 합니다.

## Vitest와 Playwright

`package.json`이나 JavaScript·TypeScript 소스, `tsconfig.json`이 있는 프로젝트에서 `ade init`을 실행하면 Vitest와 @playwright/test를 개발 의존성에 추가하고 프로젝트의 Playwright 버전에 맞는 Chromium을 준비합니다. 첫 실행에는 다운로드가 필요할 수 있습니다. 빈 폴더라면 개발 절차만 설치합니다.

| 실행 명령                             | 새 프로젝트의 동작                                                          |
| ------------------------------------- | --------------------------------------------------------------------------- |
| `npm run test:unit` 또는 `npm test`   | Vitest로 단위 테스트를 한 번 실행합니다. e2e 폴더는 제외합니다.             |
| `npm run test:e2e` 또는 `npm run e2e` | Playwright로 tests/e2e의 테스트를 Chromium에서 실행합니다.                  |
| `npx ade init --skip-browser`         | 패키지는 설치하고 Chromium 설치는 미룹니다.                                 |
| `npx ade init --skip-install`         | 설정과 의존성 선언만 작성합니다. 패키지와 브라우저를 다운로드하지 않습니다. |

pnpm 프로젝트에서는 `pnpm run test:unit`과 `pnpm run test:e2e`를 사용합니다. 브라우저 설치가 실패하면 원인을 해결한 뒤 `ade init`을 다시 실행하세요. 브라우저 캐시는 여러 프로젝트에서 공유될 수 있습니다.

새 TypeScript 프로젝트에서는 `vitest.config.mts`와 `playwright.config.ts`, `tests/unit/ade.test.ts`와 `tests/e2e/ade.spec.ts`를 생성합니다. JavaScript 프로젝트에는 같은 이름의 .mjs 파일을 사용합니다. 단위 예제는 중복 제거를 확인하고 브라우저 예제는 서버 없이 체크박스를 클릭합니다. 예제가 통과하면 테스트 도구가 작동하는 것입니다. 앱 동작을 검증하려면 실제 코드와 테스트용 앱에 맞게 예제를 바꾸고 테스트 제목에 명세의 인수 조건 ID를 넣으세요.

새 Vitest 설정은 다른 작업 사본의 테스트가 섞이지 않도록 프로젝트 루트의 `.claude/worktrees/`, `.worktrees/`, `worktrees/`를 제외합니다. 기존 실행 스크립트와 도구 버전은 유지합니다. 기존에 별도 설정이 있는 실행기는 해당 설정과 테스트를 그대로 사용합니다. Vite 설정이 있으면 새 Vitest 설정으로 가리지 않습니다. 기존 tsconfig가 src만 포함해도 테스트를 린트할 수 있도록 ESLint를 새로 설정할 때 `tsconfig.ade-tests.json`을 추가할 수 있습니다. 기존 ESLint 설정을 쓰는 프로젝트는 해당 설정이 테스트 경로를 포함하는지 확인하세요.

## TypeScript 자동 설정

현재 폴더에 `tsconfig.json`이 있거나 `package.json`의 dependencies 또는 devDependencies에 typescript가 있으면 자동으로 설정합니다. 하위 폴더를 포함해 `.ts`, `.tsx`, `.mts`, `.cts` 소스만 있어도 적용합니다. 선언 파일, 숨김 폴더, node_modules, dist, build, coverage 등은 감지에서 제외합니다. JavaScript 전용 프로젝트는 아래 TypeScript 품질 설정을 생략합니다.

- `tsconfig.json`이 없으면 strict, noEmit, noUncheckedIndexedAccess, exactOptionalPropertyTypes를 포함하는 설정을 만듭니다.
- ESLint 설정이 없으면 `eslint.config.mjs`를 만들어 타입 정보에 기반한 규칙과 함수 크기·복잡도 제한을 적용합니다. 새 설정은 ESLint 10을 사용합니다. 구형 .eslintrc 또는 eslintConfig만 있고 ESLint 버전이 없을 때는 호환을 위해 지원이 종료된 8.57.1을 지정합니다. 이 경우 기존 설정을 최신 형식으로 이전하는 것을 권장합니다.
- Prettier 설정이 없으면 `.prettierrc`에 들여쓰기 4칸, 작은따옴표, 줄 너비 100을 설정합니다. `.prettierignore`가 없으면 빌드 결과와 QA 기록 등을 제외합니다.
- 기존 설정 파일, 스크립트와 도구 버전이 우선합니다. 기존 설정끼리의 호환성은 확인해야 합니다. package.json이 없으면 private으로 생성합니다.

`packageManager`를 우선하고 없으면 잠금 파일로 pnpm, Yarn, Bun을 선택합니다. 기본값은 npm입니다. TypeScript, ESLint, typescript-eslint, eslint-config-prettier, Prettier의 누락된 선언을 추가하고 해당 관리자로 설치하므로 잠금 파일도 바뀔 수 있습니다. 설치 단계의 스크립트는 비활성화합니다. 네트워크를 쓰지 않고 설정과 선언만 작성하려면 `npx ade init --skip-install`을 실행한 뒤 프로젝트의 일반 설치 절차를 따르세요.

| npm 실행 예                               | 새로 추가되는 스크립트의 역할                     |
| ----------------------------------------- | ------------------------------------------------- |
| `npm run check`                           | 타입 검사 → 린트 → 포맷 검사 순서로 실행          |
| `npm run typecheck`                       | tsc로 검사. 프로젝트 참조가 있으면 빌드 모드 사용 |
| `npm run lint` / `npm run lint:fix`       | 경고도 실패로 처리 / 가능한 문제 자동 수정        |
| `npm run format:check` / `npm run format` | TypeScript 파일의 포맷 확인 / 변경                |

`init`은 소스를 자동 수정하지 않습니다. 초기화 후 프로젝트에 맞는 패키지 관리자로 `check`와 기존 테스트를 실행하고, 명세 상태는 별도로 `ade qa check`로 확인하세요.

## 실행 중인 앱 탐색

브라우저를 사용하는 기능에는 Chromium이 필요합니다. 프로젝트에서 다른 버전의 Playwright를 사용 중이어도 ADE와 같은 버전으로 브라우저를 설치합니다. 아래 예시는 폐기 가능한 로컬 테스트 앱이 3000번 포트에 떠 있다고 가정합니다.

```sh
npx playwright@1.66.1 install chromium
npx ade explore http://127.0.0.1:3000 --allow-local --no-ai --profile quick
npx ade serve
```

탐색 결과 JSON에서 HTML과 JSON 보고서 경로를 확인합니다. 관리 화면은 serve가 출력한 주소로 열고 접속 토큰이 담긴 주소는 공유하지 마세요. 실행 데이터가 들어가는 `.ade/`는 대상 프로젝트의 버전 관리에서 제외하세요. 공개 URL 탐색은 기본적으로 화면 정보를 모델에 보낼 수 있습니다. 전송을 끄려면 `--no-ai`를 사용하세요.

## 기능 명세와 테스트 연결

1. 초기화로 만든 `docs/specs/_template.md`를 프로젝트의 `docs/specs/`에 새 파일명으로 복사합니다. 기능 ID, 코드 경로, 인수 조건을 앱에 맞게 고칩니다.
2. JavaScript 또는 TypeScript 테스트의 `it` 또는 `test` 제목에 인수 조건 ID를 넣고 프로젝트의 테스트를 실행합니다.
3. 명세의 상태를 `ready`로 바꾸고 `npx ade qa check`를 실행합니다. 이 명령은 테스트 제목만 확인합니다. 명세가 없거나 모두 초안이면 검사 대상이 없어도 성공할 수 있습니다.
4. 폐기 가능한 환경에서 `npx ade qa run http://127.0.0.1:3000`으로 기존 버그를 재확인합니다. 새 시나리오 탐색은 `--ai`가 필요합니다. macOS에서 [AI를 준비](#ai-준비)하고 명세와 화면 텍스트 전송을 허용한 경우에만 사용하세요. 실제로 데이터를 바꿀 수 있습니다. 결과는 `docs/qa/`와 `.ade/qa/`에 남습니다.

## AI 준비

`ade explore`, `ade qa run --ai`, `ade code-map --ai`는 기본으로 Claude Code에 묻습니다. macOS에서 [Claude Code](https://code.claude.com/docs)를 설치하고 `claude setup-token`으로 발급한 토큰을 ADE를 실행할 폴더의 `.env.local`에 적으세요.

```sh
CLAUDE_CODE_OAUTH_TOKEN=<발급받은 토큰>
```

`.env`나 환경 변수에 적어도 됩니다. 토큰이 커밋되지 않도록 `.gitignore`에 `.env.local`과 `.env`를 넣으세요. 제외되지 않은 파일에 토큰이 있으면 실행을 시작하지 않습니다.

Codex를 쓰려면 `codex login`을 실행한 뒤 `--provider codex`를 붙입니다. ADE는 키체인이 아니라 `auth.json` 파일에 저장된 로그인만 읽습니다. 로그인이 없거나 한 시간 안에 만료되면 안내만 하고 시작하지 않습니다. 재개한 탐색은 처음 시작한 AI를 사용합니다.

## Node.js에서 호출하기

ES 모듈 파일에 아래 코드를 넣고 대상 프로젝트에서 실행합니다. TypeScript에서는 패키지의 `ExploreRequest`, `AgentOptions`, `QaAgentOptions` 타입을 가져올 수 있습니다. AI는 `createAgent({ provider: 'codex' })`와 `createQaAgent({ provider: 'codex' })`처럼 고릅니다.

```js
import { createAgent, createQaAgent } from 'auto-develop-everything';

const agent = createAgent();
const qa = createQaAgent();
try {
    console.log(agent.list());
    const gate = await qa.check.execute(process.cwd());
    console.log(gate);
    if (!gate.ready) process.exitCode = 1;
} finally {
    agent.close();
    await qa.close();
}
```
