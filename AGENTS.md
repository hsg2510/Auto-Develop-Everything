# 구현 전에 확인할 규칙

코드를 쓰기 전에 변경할 모듈, 상태를 바꿀 객체, 호출자가 받을 결과와 실패 처리 방식을 먼저 정한다.

## 개발 절차

코드를 쓰거나 고칠 때는 [ade-develop skill](.agents/skills/ade-develop/SKILL.md)을 따른다. 예시 지도와 명세 → 인터페이스 설계(IOD) → 단위 테스트·E2E와 구현 → 품질 검사와 리팩토링 → 개발 완료 확인 → 버그의 회귀 테스트 → 코드 지도 갱신 순서로 진행한다.

- 초기화 도구의 공통 규칙은 템플릿에 두고, 대상 경로는 프로젝트 분석 결과로 정한다. 환경 변경 시 초기화와 설정 이관이 같은 결과를 내는지 임시 프로젝트에서 검증한다.
- 기능 명세는 `docs/specs/`에 둔다. 동작을 바꾸면 명세를 먼저 고친다.
- 구현 전에 스킬의 규모별 설계 기준을 적용한다. 전체·변경 설계는 `docs/designs/`에 기록하고 GoF 패턴 선택 근거와 구현 진입 조건을 확인한다.
- 테스트 제목에 증명하는 인수 조건이나 버그의 ID를 적는다.
- 고급 E2E(`.ade/qa/`)를 쓰면 구현 단계에서 일반 테스트와 함께 작성하고 `ade project e2e <주소>`로 실행한다.
- 브라우저 QA(`ade qa explore`, 일반 `ade qa run`)는 CI에서만 실행한다. 개발 중에는 지원 코드(`.ade/browser-qa/`)만 작성한다.
- `docs/qa/`는 `ade qa`가 관리한다. 상태를 손으로 바꾸지 않는다.
- 사내 npm registry에 게시할 때는 [npm-release skill](.agents/skills/npm-release/SKILL.md)을 따른다. `npm publish`를 직접 실행하지 않는다. 사람이 그 버전의 게시를 승인하기 전에는 `--publish`를 쓰지 않는다.

## 모듈과 상태의 소유권

패키지를 추가하거나 의존 방향을 바꿀 때는 [설계 03–04장](docs/architecture.html#ch03)을 확인한다.
패키지의 의존 방향과 공개 진입점, 순환 참조는 `pnpm check:deps`로 검사한다. 패키지를 추가할 때는 [검사 규칙](scripts/check-deps.ts)과 TypeScript 프로젝트 참조를 함께 갱신한다.

- 다른 패키지는 공개 진입점으로만 사용한다. 순환 참조와 내부 경로 import를 피한다.
- Domain이 상태 변경과 불변식을 소유한다. 예를 들어 실행 예산은 `ExplorationRun.reserve()`가 검사하고 변경한다. CLI나 HTTP 핸들러가 잔여량을 직접 수정하지 않는다.
- `packages/adapters/runtime/launcher.ts`는 다른 프로젝트에 파일 하나로 복사된다. Node 내장 모듈만 가져오고 ADE의 다른 모듈을 쓰지 않는다. `pnpm check:deps`가 검사한다.
- Application이 유스케이스와 외부 작업에 필요한 포트를 정의한다. Playwright, Claude·Codex CLI, SQLite 구현은 어댑터에 두고 `bootstrap`에서 주입한다. Domain은 외부 SDK나 시스템 시계에 직접 의존하지 않는다.
- 공개 API에는 필요한 결과만 반환한다. 변경 가능한 내부 컬렉션이나 Playwright의 `Page`를 노출하지 않는다. [설계 22장](docs/architecture.html#ch22)

## 함수와 클래스의 크기

새 제품 코드는 함수당 복잡도 10, 중첩 깊이 3, 문장 12개, 30줄, 매개변수 5개를 상한으로 한다. `pnpm lint:strict`로 `apps/**`와 `packages/**`에서 위반을 확인한다. 기존 위반을 숨기는 예외는 추가하지 않는다. 아래는 기존 코드 전체에 적용되는 `pnpm lint`의 최소 기준이다.

| TypeScript 적용 범위                                 | 함수 줄 수 | 순환 복잡도 | 중첩 깊이 | 매개변수 수 |
| ---------------------------------------------------- | ---------: | ----------: | --------: | ----------: |
| `packages/**` 일반 코드                              |         30 |          15 |         4 |           5 |
| 전체 저장소의 `__tests__/**`, `*.test.*`, `*.spec.*` |  제한 없음 |          23 |         5 |           6 |

- 첫 행은 테스트와 `testing/`, `temp/` 하위 경로를 제외한다. `apps/` 일반 코드의 함수 크기는 `pnpm lint:strict`에서 검사한다.
- 함수 줄 수는 빈 줄과 주석 전용 줄을 뺀다. **클래스는 테스트를 포함해 최대 500줄**이며 주석 전용 줄만 빼고 빈 줄은 센다.
- 분기가 많아지면 정책 판단과 실행을 분리한다. 인자가 많아지면 호출자가 함께 다루는 값만 하나의 입력으로 묶는다. 줄 수를 맞추려고 관련 없는 작업을 한 함수로 옮기지 않는다.

## 데이터 계약과 비동기 흐름

- **외부 입력**은 경계에서 `unknown`으로 받아 검증한 뒤 내부 타입으로 변환한다. `any`, 이중 단언(`as unknown as T`), non-null 단언(`!`)으로 검증을 건너뛰지 않는다.
- **값의 부재**를 API에서 정의한다. 선택 속성의 생략과 명시적 `undefined`를 구분한다. 배열·사전 조회에 실패했을 때 누가 처리할지 정한다.
- **상태별 결과**는 구분 가능한 유니온이나 `as const`로 표현한다. 일반 코드에서 TypeScript `enum`을 쓰지 않는다. 유니온을 `switch`로 처리할 때 모든 경우를 다룬다.
- **비동기 작업**은 완료를 기다리고 실패를 처리할 주체를 정한다. 호출자가 완료를 기다려야 하면 `Promise`를 반환한다. 반환값을 무시하는 콜백에 `async` 함수를 직접 넘기지 않는다.

## 검증

첫 구현 단위가 완성되면 `pnpm typecheck`와 `pnpm lint`를 실행한다. 작업을 마칠 때 `pnpm check`(typecheck, lint, format:check, check:deps)와 `pnpm build`, 변경 범위의 테스트를 실행하고 `ade qa check --development`로 개발에서 남은 일이 없는지 확인한다. `deferred` 항목은 CI에서 확인할 일로 나눠 알린다. 구현을 변경한 경우 검증 후 `ade code-map --development`로 코드 지도를 갱신한다.
자동 검사 기준은 [ESLint 설정](eslint.config.mjs)과 [TypeScript 설정](tsconfig.base.json)을 따른다. 구조에 영향을 주는 기준이 바뀌면 이 문서도 함께 갱신한다.
