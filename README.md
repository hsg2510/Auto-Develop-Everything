# Auto Develop Everything · Feature Map Agent

HTTP(S) 주소 하나로 Chromium을 열고 화면의 컨트롤을 찾아 기능 지도와 탐색 경로를 만듭니다. 소스 코드, 셀렉터, 시나리오, 기능 목록을 입력할 필요가 없습니다. 실행이 끝나면 같은 리비전으로 만든 HTML과 JSON의 절대 경로가 출력됩니다.

## 설치와 첫 실행

Node.js 24.22.1, pnpm 10.33.0을 기준으로 검증했습니다. 아래 명령은 저장소 루트에서 실행합니다. `nvm`이 없다면 먼저 [Node.js](https://nodejs.org/)를 설치하세요.

```sh
nvm install
nvm use
corepack enable pnpm
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm build
export PATH="$PWD/node_modules/.bin:$PATH"
ade --help
```

Corepack이 없는 환경에서는 `npm install --global pnpm@10.33.0`으로 준비할 수 있습니다. PATH를 바꾸지 않아도 `pnpm exec ade` 또는 `pnpm ade`로 실행할 수 있습니다. TypeScript 코드를 바꾸면 `pnpm build`로 다시 빌드하세요.

### Codex 설정

기본 Provider는 로컬 Codex CLI입니다. 이 버전의 실제 AI 분석은 macOS의 `/usr/bin/sandbox-exec`, 네이티브 Codex 실행 파일, 파일 기반 로그인 세 가지를 사용합니다. 전용 임시 디렉터리에서 사용자 설정과 도구를 비활성화하고 실행합니다. 확인한 버전은 0.160.1입니다.

```sh
npm install --global @openai/codex@0.160.1
codex --version
codex login
codex login status
```

이미 설치·로그인했다면 다시 설치할 필요가 없습니다. 로그인 정보는 Codex가 관리하며 ADE는 `CODEX_HOME` 또는 기본 홈의 인증 파일을 읽을 수 있도록 격리 정책을 설정합니다. 자격 증명을 URL이나 CLI 인자로 넘기지 마세요. 지원되지 않는 환경, 시간 초과, 잘못된 응답에서는 해당 실행의 나머지 탐색에 규칙을 사용합니다.

**공개 주소는 기본적으로 정제한 UI 명칭·역할·근거 유형을 외부 모델로 보낼 수 있습니다.** 전송이 허용된 서비스에서만 사용하세요. 비공개 서비스에서는 `--no-ai`로 전송을 끌 수 있습니다. 로컬 허용 모드에서 전송하려면 `--ai`를 별도로 지정합니다. 스크린샷은 모델로 전송하지 않습니다.

## CLI

```sh
ade explore https://example.com
ade explore https://example.com --profile standard
ade explore https://demo.playwright.dev/todomvc/ --profile quick --no-ai --max-actions 6 --progress
```

첫 두 명령의 기본 실행 환경은 `unknown`입니다. 첫 출력 JSON에서 `serviceId`와 `runId`를 확인합니다. 이미 저장된 실행은 브라우저와 모델을 다시 호출하지 않고 발행할 수 있습니다.

```sh
ade report <service-id> --run <run-id> --format html,json
```

꺾쇠를 포함한 자리표시자를 실제 ID로 바꿉니다. `--data-dir <폴더>`를 지정했다면 두 명령에서 같은 폴더를 사용하세요. stdout은 실행 결과 한 건, `--progress`는 커밋된 이벤트를 stderr로 출력합니다. Ctrl+C로 취소하면 진행 중인 시도를 정산하고 부분 결과를 남깁니다. 입력 거부·저장 실패·시작 페이지 열기 실패는 종료 코드 1로 표시합니다.

### 탐색 범위와 예산

| 프로필        |  시간 |   시도 | 최대 깊이 | AI 호출 | 신규 기능 정체 | 설계상 동시 작업 상한 |
| ------------- | ----: | -----: | --------: | ------: | -------------: | --------------------: |
| quick         |  10분 |    300 |         8 |      30 |             50 |                     1 |
| standard      | 1시간 |  3,000 |        20 |     300 |            200 |                     2 |
| deep · 기본   | 4시간 | 15,000 |        50 |   1,500 |            500 |                     3 |
| test · 검증용 |   8분 |    450 |         8 |       1 |            100 |                     1 |

- Phase 2는 한 번에 한 작업을 실행합니다. `--strategy mixed`는 첫 화면의 새 행동부터 넓게 조사한 뒤 깊은 경로를 우선합니다. `bfs`와 `dfs`도 선택할 수 있습니다.
- `--max-actions`, `--max-depth`, `--max-ai`, `--max-duration-ms`, `--stagnation`은 선택한 프로필 상한을 낮춥니다. 시작 URL, 화면 복원과 경로 재생도 시도 예산에 포함됩니다. AI 예산 소진 시 규칙 탐색을 계속합니다.
- `Exhausted`는 후보 소진, `Waiting`은 보류 항목만 남은 경우입니다. `Stalled`는 새 기능이 나오지 않고 미시도 행동이 없는 상태에서 정체 구간에 도달한 결과입니다. `TimeLimit`, `ActionLimit`, `Cancelled`, `Failed`도 구분합니다. 종료된 실행의 기능 수만으로 서비스 전체 기능 수를 추정할 수 없습니다.

### 실행 권한

| 설정                     | 동작                                                                                                                |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| `--environment unknown`  | 같은 출처의 조회·가역 UI 중심. 불명확한 효과, 입력, 제출, 변경을 보류합니다.                                        |
| `production`, `staging`  | Phase 2에서는 동일한 읽기 제한을 유지합니다.                                                                        |
| `sandbox --isolated`     | 운영자가 격리·테스트 데이터 소유권·폐기 가능성을 확인한 환경에 한해 `--allow` 목록의 권한을 추가합니다.             |
| `--allow-local`          | 명시적인 localhost 또는 루프백 시작 주소를 허용합니다. 사설망 전체를 허용하지 않습니다.                             |
| `--service-id`, `--role` | 실행 범위를 지정합니다. 같은 서비스 ID를 다른 출처에 연결할 수 없습니다. 역할 라벨은 실제 권한을 변경하지 않습니다. |
| `--screenshots`          | 새 상태의 마스킹된 PNG를 로컬에 저장합니다. 기본은 꺼져 있습니다.                                                   |

격리된 테스트 서비스에만 다음과 같이 승인합니다. `input`은 일반 입력과 선택, `unknown`은 효과를 분류하지 못한 조작입니다. `create`, `update`, `delete`는 각각 별개로 허용합니다. 민감한 조작과 외부 발송·결제는 계속 거부합니다.

```sh
ade explore http://127.0.0.1:8080 --profile test --allow-local \
  --environment sandbox --isolated --allow input,unknown,create,update \
  --no-ai --screenshots
```

대상은 직접 승인한 서비스로 제한하세요. UI 분류, GET 요청 검사와 마스킹에는 한계가 있습니다. GET으로 변경을 일으키는 서비스나 개인 정보가 많은 서비스에서는 격리된 복제본을 사용하세요. 자동 소유권 판정·생성 데이터 정리·로그인은 지원하지 않습니다.

## Library API

같은 워크스페이스에서 빌드한 뒤 다음과 같이 호출합니다. `createAgent`가 실제 어댑터를 조립하고 SDK의 `FeatureMapAgentFacade`를 반환합니다. 종료 시 SQLite 연결을 닫아야 합니다.

```ts
import { createAgent } from '@ade/bootstrap';

const agent = createAgent({ root: '.ade' });
try {
    const run = await agent.explore({
        url: 'https://example.com',
        profile: 'quick',
        ai: false,
        maxActions: 10,
    });
    const events = agent.events(run.serviceId, run.runId);
    const report = await agent.report(run.serviceId, run.runId, ['html', 'json']);
    console.log(events.length, report.files);
} finally {
    agent.close();
}
```

`explore`의 두 번째 인자로 `AbortSignal`을 전달할 수 있습니다. `createAgent({ model, observers, onModelTime })`에서 `ModelProviderPort` 구현체, 커밋 이후 이벤트 구독자, 모델 지연 시간 측정 함수를 바꿀 수 있습니다.

## 결과 읽기

기본 저장소는 `.ade/ade.sqlite`입니다. 같은 폴더의 `<serviceId>/<runId>/` 아래에 다음 파일이 생깁니다.

- `index.html`을 브라우저에서 열면 기능을 검색하고 근거 단계로 필터링할 수 있습니다. 기능 관계와 상태 전이의 연결 노드를 선택해 이동합니다. 행동 기록과 보류 탭에서 실패·정책 사유를 확인합니다.
- `feature-map.json`은 HTML 속 `script#report-data`와 같은 실행 리비전입니다. `features`에서 `claims`와 `evidenceIds`를 따라가고, `transitions`의 `attemptId`로 실제 시도를 찾습니다. 각 상태의 `template`, `instances`, `path`는 공통 화면 유형·실제 주소·도달 경로입니다.
- `evidence/`에 스냅샷과 선택적 PNG가 있습니다. HTML은 서버 없이 동작합니다. 근거 파일을 함께 보려면 폴더 전체를 이동하세요. 재발행 시 유실·변조된 근거에 `missing`이 표시됩니다.

`Inferred`는 가설, `Discovered`는 UI 발견, `Executed`는 조작 전달, `Observed`는 전후 변화, `Reproduced`는 복원 후 재관찰입니다. `Verified`에는 관찰과 버전이 있는 판정 기준의 PASS가 필요합니다. 기본 탐색은 임의의 서비스에 올바른 동작 기준을 가정하지 않습니다.

## 코드와 검증

| 경로                                                         | 구현 및 테스트                                             |
| ------------------------------------------------------------ | ---------------------------------------------------------- |
| `packages/contracts`, `packages/application/ports`           | 런타임 스키마, DTO, 브라우저·저장·분석 계약                |
| `packages/domain/{knowledge,exploration,scenarios}`          | 기능 그래프, 등급, 정책, 예산, 시나리오와 인접 단위 테스트 |
| `packages/application/{orchestration,use-cases,analysis}`    | 상태 지문, 작업 큐, Command 실행, 실행 원장, 모델 검증     |
| `packages/adapters/{playwright,codex-cli,sqlite,filesystem}` | 실제 외부 연동 및 인접 계약·통합 테스트                    |
| `packages/reporting`                                         | 오프라인 HTML, JSON, 트리와 그래프                         |
| `packages/sdk`, `packages/bootstrap`, `apps/cli`             | 공개 API, 의존성 주입, Commander 진입점                    |
| `benchmarks/fixture-web`, `benchmarks/evaluator`             | 독립 서비스와 평가 프로세스 전용 정답·채점기               |
| `tests/library.test.ts`, `tests/e2e`                         | SDK 통합, 실제 CLI, Chromium 재생, 오프라인 HTML           |

```sh
pnpm typecheck
pnpm lint
pnpm format:check
pnpm build
pnpm check:deps
pnpm test
pnpm e2e
```

`pnpm test`는 Vitest로 단위·통합 테스트를 실행합니다. 기본 테스트는 실제 모델 비용을 발생시키지 않습니다. `pnpm e2e`는 게스트가 접근할 수 있는 85개 기능과 다섯 경로를 검사하고 `.ade/benchmark/<serviceId>/<runId>/benchmark.json`에 점수를 남깁니다. 직원 전용 15개는 접근 차이를 별도 확인합니다. 실제 AI를 작게 점검하려면 `ade explore https://example.com --profile test --max-ai 1 --max-actions 2` 실행 후 `run.aiCalls`, `diagnostics`와 `origin: "inference"`인 주장을 함께 확인하세요.

설계 기준과 확장 계획은 [아키텍처 원본](docs/architecture.html), 기술 선택과 9개 패턴, 지원 범위 차이는 [구현 기록](docs/implementation.md)에 정리했습니다.

실제 측정값, 실패 원인과 재실행 ID는 [검증 기록](docs/verification.md)에서 확인할 수 있습니다.
