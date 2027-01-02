# ADE 저장소의 실행 규칙

ADE 자체를 개발할 때만 적용한다. 공통 절차는 [ade-develop 스킬](../.agents/skills/ade-develop/SKILL.md)에, 코드 구조와 작성 규칙은 [AGENTS.md](../AGENTS.md)에 있다.

## 명령

Node.js는 `.nvmrc`, pnpm은 `package.json`의 `packageManager`에 적힌 버전을 쓴다. 저장소 루트에서 실행한다. npm이나 yarn으로 설치하지 않는다.

| 용도               | 명령                                                                                                                       |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| 첫 구현 단위 확인  | `pnpm typecheck`, `pnpm lint`                                                                                              |
| 강화 기준 검사     | `pnpm lint:strict`. 제품 코드의 함수 한도와 React Hooks 등을 검사한다. 기존 위반까지 보고하며 기본 check와 별도로 실행한다 |
| 전체 정적 검사     | `pnpm check`. typecheck 다음에 lint, format:check, check:deps를 동시에 실행한다                                            |
| 아키텍처 검사      | `pnpm check:deps`. 의존 방향, 공개 진입점, 순환 참조와 `launcher.ts`의 독립성                                              |
| 형식과 린트 정리   | `pnpm format`, `pnpm lint:fix`. 다른 사람이 고치던 파일까지 바뀌지 않는지 본다                                             |
| 단위·통합 테스트   | `pnpm test`. 빌드한 뒤 Vitest를 실행한다                                                                                   |
| 일부 테스트        | `pnpm build` 후 `pnpm exec vitest run <파일>`                                                                              |
| 일반 E2E           | `pnpm e2e`. 화면, 탐색, QA 실행을 바꿨을 때 실행한다                                                                       |
| 빌드               | `pnpm build`. 패키지, 배포용 스킬과 관리 화면을 함께 만든다                                                                |
| 설치·브라우저 준비 | `pnpm install --frozen-lockfile`, `pnpm exec playwright install chromium`                                                  |

설치와 브라우저 준비는 사용자가 승인했을 때만 실행한다. 린트는 경고도 실패로 처리한다. 규칙을 끄거나 `eslint-disable`로 덮지 않는다.

### ADE 실행

- 이 저장소의 소스로 빌드한 CLI를 쓴다. 공통 스킬의 `ade`는 여기서 `pnpm exec ade`다.
- CLI는 `apps/cli/dist`를 실행한다. 소스나 스킬을 바꿨으면 먼저 `pnpm build`를 실행한다. 빌드하지 않으면 이전 코드의 결과가 나온다.
- 전역에 설치한 `ade`, 사내 registry의 배포본, 다른 프로젝트의 `.ade/ade.mjs`로 이 저장소를 검증하지 않는다.
- 이 저장소의 루트에서 `ade init`과 `ade project init`을 실행하지 않는다. 설치 동작은 테스트가 만드는 임시 폴더에서 확인한다.

## 구조

- 패키지의 소유권과 의존 방향은 [AGENTS.md](../AGENTS.md)와 [설계 03–04장](../docs/architecture.html#ch03), 공개 API는 [설계 22장](../docs/architecture.html#ch22)을 따른다.
- 패키지를 추가하거나 의존 방향을 바꾸면 [검사 규칙](../scripts/check-deps.ts)과 TypeScript 프로젝트 참조를 함께 고친다.
- 함수와 클래스의 크기, 복잡도 상한은 AGENTS.md의 표와 [ESLint 설정](../eslint.config.mjs)을 따른다.
- 이 저장소가 채택한 GoF 패턴과 이유는 [설계 21장](../docs/architecture.html#ch21)에 있다. 2단계와 품질 검토에서 대조한다.

- ADE 자체는 수동 품질 설정을 쓴다. 경로를 바꿀 때는 해당 패키지의 tsconfig, 루트 ESLint와 테스트 수집 범위를 확인한다. 소비자 설정 이관은 임시 프로젝트에서만 검사한다.

### 공통 스킬과 배포

- `.agents/skills/ade-develop/`은 이 저장소와 `ade init`이 함께 쓰는 원본이다. `.claude/skills/ade-develop`은 이 폴더를 가리키는 링크다. 배포용 사본을 따로 만들지 않는다.
- ADE에만 해당하는 명령, 경로와 규칙은 공통 스킬에 넣지 않고 이 파일에 적는다.
- 공통 스킬을 바꾸면 [ade init 명세](../docs/specs/ade-init.md)를 확인하고 `apps/cli/init.ts`에서 직전 배포본을 갱신 대상으로 인식하는지 테스트한다. 사용자가 고친 파일은 덮어쓰지 않아야 한다.

## 시험 환경

- 관리 화면은 빌드한 뒤 `pnpm exec ade --data-dir <임시 폴더> serve --port 4173`으로 띄운다. 기본 데이터 폴더인 `.ade`에는 실제 실행 기록이 있으므로 시험에 쓰지 않는다.
- 출력된 주소에 접속 토큰이 있다. 문서, 보고서, 커밋에 옮기지 않는다.
- 탐색 대상은 저장소의 시험용 앱이나 폐기해도 되는 로컬 앱으로 한정한다. 실제 서비스에는 실행하지 않는다.
- 이 저장소의 `.ade/qa/`에는 고급 E2E 원본이 없다. 사용자가 도입을 정하기 전에는 `pnpm e2e`로 확인한다.
- 이 저장소에는 브라우저 QA 지원 코드(`.ade/browser-qa/`)도 없다. 관리 화면에 도입할지는 사용자가 정한다.
- 브라우저 QA는 CI에서만 실행한다. 이 저장소를 개발할 때 `ade qa explore`와 일반 `ade qa run`을 저장소의 앱에 직접 실행하지 않는다. 두 명령의 구현은 `pnpm test`와 `pnpm e2e`가 시험용 앱과 공급자 대역으로 확인한다.

## 안전 제약

- `.env`, `.env.local`, `.npmrc`와 토큰을 읽거나 출력하지 않는다. 테스트가 실제 인증 정보에 의존하지 않게 한다.
- `--ai`를 붙인 명령과 AI를 쓰는 `ade explore`는 외부 전송이다. 사용자가 이번 작업에서 허용했을 때만 실행한다. 공급자 동작은 테스트 대역으로 먼저 확인한다.
- `npm publish`를 직접 실행하지 않는다. 게시는 [npm-release 스킬](../.agents/skills/npm-release/SKILL.md)을 따르고 사람이 그 버전을 승인하기 전에는 `--publish`를 쓰지 않는다.
- 버전 변경, 커밋, 푸시와 태그는 사용자가 요청했을 때만 한다.
- `.ade/`의 실행 기록, `~/.ade`, 다른 worktree와 사용자가 커밋하지 않은 변경을 지우거나 되돌리지 않는다.
- `docs/qa/`는 `ade qa`가, `docs/code-map.html`은 `ade code-map`이 관리한다. 손으로 고치지 않는다.

## 완료 기준

공통 스킬의 ‘끝내는 기준’에 다음을 더한다.

- `pnpm check`, `pnpm build`, 변경 범위의 테스트가 통과한다. 여러 패키지나 배포 파일에 영향을 주면 `pnpm test` 전체를, 화면이나 브라우저 동작을 바꿨으면 `pnpm e2e`도 실행한다.
- 마지막 소스로 빌드한 `pnpm exec ade qa check --development`가 `"ready": true`를 출력하고 `warnings`가 비어 있다. `deferred`는 CI에서 확인할 항목으로 나눠 알린다.
- 구현을 바꿨으면 검증 후 `pnpm exec ade code-map --development`로 코드 지도를 갱신한다.
- 구조에 영향을 주는 기준이 바뀌면 AGENTS.md와 이 파일을 함께 고친다.
