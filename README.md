# Auto Develop Everything · Feature Map Agent

HTTP(S) 주소 하나로 Chromium을 열고 화면의 컨트롤을 찾아 기능 지도와 탐색 경로를 만듭니다. 소스 코드, 셀렉터, 시나리오, 기능 목록을 입력할 필요가 없습니다. 실행이 끝나면 같은 리비전으로 만든 HTML과 JSON의 절대 경로가 출력됩니다.

로그인이나 권한이 필요한 화면을 만나면 요청을 남기고 나머지를 계속 탐색합니다. 실행은 일시 정지하거나 프로세스가 갑자기 종료된 뒤에도 이어갈 수 있습니다. 격리된 테스트 환경에서는 필요한 데이터를 직접 만들고, 자신이 만든 것으로 확인된 데이터만 정리합니다.

`ade serve`를 실행하면 브라우저에서 탐색을 시작하고 멈추고 결과를 비교하는 관리 화면이 열립니다. 이전 실행을 기준으로 달라진 곳만 다시 탐색할 수도 있습니다.

Canvas와 WebGL 그림 속 도형, 스스로 바뀌는 영역, 여러 설정이 함께 맞아야 쓸 수 있는 컨트롤도 확인합니다. 화면의 스타일과 기능까지 가는 가장 짧은 길, 화면에서 정리한 데이터 종류도 보고서에 담습니다.

프로젝트 폴더를 알려 주면 코드도 읽어, 찾은 기능이 코드의 어디에 있고 코드와 어떻게 다른지 함께 보여 줍니다. 폴더를 주지 않으면 지금까지와 똑같이 브라우저만 사용합니다.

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

Corepack이 없는 환경에서는 `npm install --global pnpm@10.33.0`으로 준비할 수 있습니다. PATH를 바꾸지 않아도 `pnpm exec ade` 또는 `pnpm ade`로 실행할 수 있습니다. 코드를 바꾸면 `pnpm build`로 다시 빌드하세요. 관리 화면도 이 명령으로 함께 만들어집니다.

### Codex 설정

기본 Provider는 로컬 Codex CLI입니다. 이 버전의 실제 AI 분석은 macOS의 `/usr/bin/sandbox-exec`, 네이티브 Codex 실행 파일, 파일 기반 로그인 세 가지를 사용합니다. 전용 임시 디렉터리에서 사용자 설정과 도구를 비활성화하고 실행합니다. 확인한 버전은 0.175.0입니다.

```sh
npm install --global @openai/codex@0.175.0
codex --version
codex login
codex login status
```

이미 설치·로그인했다면 다시 설치할 필요가 없습니다. 로그인 정보는 Codex가 관리하며 ADE는 `CODEX_HOME` 또는 기본 홈의 인증 파일을 읽을 수 있도록 격리 정책을 설정합니다. 자격 증명을 URL이나 CLI 인자로 넘기지 마세요. 지원되지 않는 환경, 시간 초과, 잘못된 응답에서는 해당 실행의 나머지 탐색에 규칙을 사용합니다.

**공개 주소는 기본적으로 정제한 UI 명칭·역할·근거 유형을 외부 모델로 보낼 수 있습니다.** 전송이 허용된 서비스에서만 사용하세요. 비공개 서비스에서는 `--no-ai`로 전송을 끌 수 있습니다. 로컬 허용 모드에서 전송하려면 `--ai`를 별도로 지정합니다. 스크린샷은 모델로 전송하지 않습니다. 표의 행이나 목록 항목에 든 사람 이름 같은 내용도 제외하지만, 제목이나 본문에 있는 이름까지 모두 가려내지는 못합니다.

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

꺾쇠를 포함한 자리표시자를 실제 ID로 바꿉니다. `--data-dir <폴더>`를 지정했다면 모든 명령에서 같은 폴더를 사용하세요. stdout은 실행 결과 한 건, `--progress`는 커밋된 이벤트를 stderr로 출력합니다. 입력 거부·저장 실패·시작 페이지 열기 실패는 종료 코드 1로 표시합니다.

### 관리 화면

```sh
ade serve
```

출력된 JSON의 `url`을 브라우저에서 여세요. 이 컴퓨터에서만 접속할 수 있고, 주소에 들어 있는 접속 토큰은 서버를 다시 시작할 때마다 바뀝니다. 주소를 다른 사람에게 보내지 마세요. 포트를 고정하려면 `--port 4173`처럼 지정합니다.

- 탐색을 시작하고, 일시정지하고, 이어서 탐색하거나 끝냅니다. 한 서버에서 동시에 두 개까지 탐색합니다.
- 진행 상황이 실시간으로 바뀝니다. 연결이 끊기면 다시 연결해 놓친 부분부터 받습니다.
- 기능, 화면 지도, 진행 기록, 남긴 항목을 봅니다. 마스킹된 스크린샷도 함께 표시합니다.
- 사용자가 해야 할 일에 답합니다. 답한 뒤에는 ‘이어서 탐색’을 눌러야 막혔던 기능을 확인합니다.
- CLI로 시작한 실행도 같은 `--data-dir`이면 목록에 나옵니다.

Ctrl+C로 끝내면 이 서버가 진행하던 탐색을 일시정지하고 저장합니다. 테스트 계정 환경 변수는 관리 화면에 입력하지 않고 `ade serve`를 실행하는 터미널에서 지정합니다.

### 실행 비교

```sh
ade runs
ade compare <service-id> --head <run-id> --base <이전-run-id>
```

`--base`를 생략하면 같은 주소·환경·역할의 바로 이전 실행과 비교합니다. 결과는 기능별 판단과 이유, 역할별 기능 수입니다.

| 판단          | 뜻                                                                                  |
| ------------- | ----------------------------------------------------------------------------------- |
| `Added`       | 이번에 처음 봤습니다. 이전에 없었다는 뜻은 아닙니다.                                |
| `Modified`    | 이름, 입력 항목, 입력 조건, 실행 결과 중 하나가 달라졌습니다.                       |
| `Unchanged`   | 같은 역할로 같은 화면에서 실행해 같은 결과를 봤습니다.                              |
| `NotObserved` | 이번에 보지 못했습니다. 화면에 들어가지 않은 경우 등 이유를 함께 표시합니다.        |
| `Reappeared`  | 비교한 이전 실행에는 없지만 그보다 더 이전 실행에서 본 기능입니다.                  |
| `Unconfirmed` | 두 실행에 모두 있지만 한쪽에서 동작 결과를 보지 못해 달라졌는지 판단할 수 없습니다. |

삭제됐다고 단정하는 판단은 없습니다. 주소나 환경, 기본 역할이 다른 실행은 비교하지 않습니다.

### 달라진 곳만 다시 탐색

```sh
ade explore https://example.com --since latest
```

이전 실행에서 결과까지 확인한 기능은 건너뛰고, 새로 보이거나 달라진 곳을 확인합니다. `latest` 대신 실행 ID를 지정할 수 있습니다. 기준은 같은 주소·환경·역할로 끝난 실행이어야 합니다.

건너뛴 기능도 약 5개 중 1개는 매번 다르게 골라 다시 실행합니다. 화면에 새 컨트롤이 보이거나 결과가 기준과 다르면 그 화면의 나머지 기능도 다시 확인합니다. 그래도 화면에 드러나지 않은 채 동작만 바뀐 기능은 놓칠 수 있습니다. 전부 확인하려면 `--since` 없이 실행하세요.

### 멈추고 이어가기

```sh
ade pause <run-id>
ade resume <run-id>
ade cancel <run-id>
```

다른 터미널에서 실행해도 되고, 원래 프로세스가 이미 종료된 뒤에도 됩니다.

- `pause`는 진행 중인 조작을 정산하고 멈춥니다. `resume`은 마지막으로 저장된 단계부터 이어갑니다. 프로세스가 강제 종료된 실행도 같은 명령으로 재개합니다. 결과를 확인하지 못한 변경은 서비스에서 먼저 찾아보고, 찾지 못하면 다시 보내지 않고 요청으로 남깁니다.
- `resume --allow input,unknown`처럼 권한 목록을 바꿀 수 있습니다. 회수한 권한이 필요한 대기 작업은 보류됩니다. 권한 추가는 격리된 sandbox에서만 됩니다.
- `cancel`과 Ctrl+C는 실행을 끝냅니다. 취소한 실행은 재개할 수 없고 만든 테스트 데이터도 그대로 둡니다. 나중에 이어가려면 `pause`를 사용하세요.
- 한 실행은 한 프로세스만 진행합니다. 두 번째 `resume`은 거부됩니다.

### 요청에 답하기

로그인, 권한, 관리자 승인, 결과를 알 수 없는 변경처럼 Agent가 해결할 수 없는 조건은 요청으로 저장됩니다. 다른 경로는 계속 탐색합니다. 관리자 승인처럼 다른 사람만 풀 수 있는 조건은 발견하는 즉시 요청합니다. 남은 작업이 모두 답을 기다리면 `Waiting` 상태로 저장하고 종료합니다.

```sh
ade requests <run-id>
ade resolve <request-id> --recheck
```

| 선택        | 동작                                                                           |
| ----------- | ------------------------------------------------------------------------------ |
| `--recheck` | 브라우저에서 조건을 다시 확인합니다. 충족되지 않았으면 요청이 그대로 남습니다. |
| `--login`   | 로그인 창을 엽니다. 직접 로그인한 뒤 새 브라우저에서 세션을 확인합니다.        |
| `--approve` | 격리된 sandbox에서 요청한 종류의 변경을 허용합니다.                            |
| `--defer`   | 해당 기능을 미루고 나머지를 마칩니다. 나중에 다시 답할 수 있습니다.            |
| `--cancel`  | 요청을 거절합니다. 해당 기능은 탐색하지 않습니다.                              |

답했다는 사실만으로는 해결되지 않습니다. Playwright가 화면에서 조건을 확인해야 `Resolved`가 됩니다. 종료된 실행이었다면 답한 뒤 `ade resume <run-id>`로 이어가세요. `ade explore --mode interactive`는 프로세스를 끝내지 않고 답을 기다립니다.

### 로그인이 필요한 서비스

```sh
ade explore https://example.com --login-role member --account-label "표시되는 이름"
```

공개 화면을 먼저 탐색하고, 로그인 화면을 만나면 `LoginRequired` 요청을 남깁니다. `ade resolve <request-id> --login`을 실행하면 전용 Chromium 창이 열립니다. 아이디와 비밀번호, 인증번호는 그 창에 직접 입력하세요. 로그인 중에는 화면 수집, 스크린샷, 모델 전송을 하지 않습니다. 창을 닫은 뒤 별도 브라우저에서 보호된 화면이 열리는지 확인해야 세션을 인정합니다.

- 세션은 `<data-dir>/sessions`에 소유자만 읽을 수 있는 파일로 저장합니다. 서비스·환경·계정 라벨·역할이 모두 같을 때만 다시 사용합니다. 이 폴더는 공유하거나 백업에 넣지 마세요. 폴더를 지우면 저장된 세션도 사라집니다.
- `--account`는 저장된 세션을 구분하는 라벨입니다. 실제 계정 이름을 쓰지 마세요. `--account-label`을 지정하면 로그인된 화면에 그 문구가 보일 때만 세션을 인정합니다. 재개할 때 쓰려고 로컬 SQLite에 저장하며 보고서에는 넣지 않습니다. 이름보다 `회원 전용`처럼 역할을 나타내는 문구를 권합니다. `--no-login`은 로그인을 요청하지 않습니다.
- 격리된 sandbox의 테스트 계정은 `ADE_LOGIN_ID`, `ADE_LOGIN_SECRET` 환경 변수로 줄 수 있습니다. `ADE_LOGIN_ID_MEMBER`처럼 역할 이름을 붙이면 역할마다 다르게 지정됩니다. 다른 환경에서는 이 값을 읽지 않습니다.
- 다른 출처로 이동하는 SSO 로그인은 지원하지 않습니다.

### 탐색 범위와 예산

| 프로필        |  시간 |   시도 | 최대 깊이 | AI 호출 | 신규 기능 정체 | 기본 동시 작업 |
| ------------- | ----: | -----: | --------: | ------: | -------------: | -------------: |
| quick         |  10분 |    300 |         8 |      30 |             50 |              1 |
| standard      | 1시간 |  3,000 |        20 |     300 |            200 |              2 |
| deep · 기본   | 4시간 | 15,000 |        50 |   1,500 |            500 |              3 |
| test · 검증용 |   8분 |    450 |         8 |       1 |            100 |              1 |

- `--workers <1-4>`로 동시에 사용할 브라우저 수를 바꿉니다. 예산은 모든 Worker가 함께 쓰고, 데이터를 바꾸는 작업은 계정마다 한 번에 하나만 실행합니다. `--strategy mixed`는 첫 화면의 새 행동부터 넓게 조사한 뒤 깊은 경로를 우선합니다. `bfs`와 `dfs`도 선택할 수 있습니다.
- `--max-actions`, `--max-depth`, `--max-ai`, `--max-duration-ms`, `--stagnation`은 선택한 프로필 상한을 낮춥니다. 시작 URL, 화면 복원과 경로 재생도 시도 예산에 포함됩니다. AI 예산 소진 시 규칙 탐색을 계속합니다.
- `Exhausted`는 후보 소진, `Waiting`은 보류 항목만 남은 경우입니다. `Stalled`는 새 기능이 나오지 않고 미시도 행동이 없는 상태에서 정체 구간에 도달한 결과입니다. `TimeLimit`, `ActionLimit`, `Cancelled`, `Failed`도 구분합니다. 이 값은 끝난 이유이며, `status`는 실행이 `Paused`, `Waiting`, `Interrupted`, `Finished` 중 어디에 있는지 알려줍니다. 종료된 실행의 기능 수만으로 서비스 전체 기능 수를 추정할 수 없습니다.

### 실행 권한

| 설정                     | 동작                                                                                                                     |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| `--environment unknown`  | 같은 출처의 조회·가역 UI 중심. 불명확한 효과, 입력, 제출, 변경을 보류합니다.                                             |
| `production`, `staging`  | `unknown`과 같은 읽기 제한을 유지합니다.                                                                                 |
| `sandbox --isolated`     | 운영자가 격리·테스트 데이터 소유권·폐기 가능성을 확인한 환경에 한해 `--allow` 목록의 권한을 추가합니다.                  |
| `--allow-local`          | 명시적인 localhost 또는 루프백 시작 주소를 허용합니다. 사설망 전체를 허용하지 않습니다.                                  |
| `--service-id`, `--role` | 실행 범위를 지정합니다. 같은 서비스 ID를 다른 출처에 연결할 수 없습니다. `--role`은 로그인하지 않은 방문자의 라벨입니다. |
| `--screenshots`          | 새 상태의 마스킹된 PNG를 로컬에 저장합니다. 기본은 꺼져 있습니다.                                                        |

격리된 테스트 서비스에만 다음과 같이 승인합니다. `input`은 일반 입력과 선택, `unknown`은 효과를 분류하지 못한 조작입니다. `create`, `update`, `delete`는 각각 별개로 허용합니다. 민감한 조작과 외부 발송·결제는 계속 거부합니다.

```sh
ade explore http://127.0.0.1:8080 --profile test --allow-local \
  --environment sandbox --isolated --allow input,unknown,create,update \
  --no-ai --screenshots
```

읽기 전용 환경에서는 페이지와 Web Worker가 보내는 쓰기 요청을 모두 막습니다. 요청할 때마다 대상 주소가 허용된 공개 주소인지 다시 확인합니다. 대상은 직접 승인한 서비스로 제한하세요. UI 분류, GET 요청 검사와 마스킹에는 한계가 있습니다. GET으로 변경을 일으키는 서비스나 개인 정보가 많은 서비스에서는 격리된 복제본을 사용하세요.

### 테스트 데이터

`create`를 허용하면 `ade-`로 시작하는 표식을 이름에 넣어 레코드를 만듭니다. 새로 연 조회 화면에서 그 표식이 정확히 한 건 보일 때만 자신의 데이터로 기록합니다. 삭제와 행 안의 수정은 그 표식이 확인된 곳에서만 실행합니다. 이름 규칙이 비슷한 다른 데이터는 건드리지 않습니다.

표시 설정이나 필터처럼 특정 레코드에 속하지 않는 수정 버튼은 서버에 쓰는 요청을 막은 채 눌러 봅니다. 화면만 바뀌면 기능으로 기록하고, 서버에 쓰려고 하면 요청을 차단하고 `ownership-unconfirmed`로 보류합니다. `저장` 버튼만 있는 생성 폼도 여기에 해당해 데이터를 만들지 않을 수 있습니다.

`delete`까지 허용하면 실행이 끝날 때 하위 데이터부터 삭제하고, 다시 조회해 사라졌는지 확인합니다. 마지막으로 확인한 모습과 달라졌거나, 여러 건이 보이거나, 삭제 버튼이 없으면 그대로 두고 이유를 보고서에 남깁니다. `--no-cleanup`은 데이터를 보존합니다. `Waiting`이나 `Paused` 상태에서는 아직 정리하지 않습니다.

### 심층 분석

보고서와 관리 화면의 ‘심층 분석’ 탭에서 여섯 가지를 봅니다. 별도 명령은 없으며 탐색한 만큼 채워집니다.

| 항목         | 내용                                                                                           |
| ------------ | ---------------------------------------------------------------------------------------------- |
| 복합 조건    | 여러 설정이 함께 맞아야 쓸 수 있는 컨트롤과, 설정을 하나씩 빼며 확인한 결과                    |
| 그림 속 조작 | Canvas·WebGL에서 찾은 도형. `동작 확인`, `후보 · 확인 전`, `반응 없음`으로 구분                |
| 실시간 영역  | 시계나 새 소식처럼 누르지 않아도 바뀌는 영역                                                   |
| 도메인 모델  | 양식과 컨트롤 이름에서 정리한 데이터 종류, 입력 규칙, 할 수 있는 작업                          |
| 시각 디자인  | 화면이 실제로 쓰는 글꼴, 색, 간격, 모서리, 전환                                                |
| 최단 경로    | 시작 화면에서 기능까지 가는 가장 짧은 길. 처음 찾은 길보다 짧아졌는지와 실제로 실행했는지 표시 |

그림 속 도형은 눌렀을 때 무슨 일이 생기는지 알 수 없습니다. 격리된 환경에서 `unknown`을 허용해야 누릅니다. 허용하지 않으면 모두 후보로 남습니다. 조건 실험과 도형 비교는 `standard`와 `deep` 프로필에서 실행합니다.

```sh
ade explore http://127.0.0.1:3000 --allow-local --profile deep \
  --environment sandbox --isolated --allow read,ui,input,update,unknown
```

그림은 이 컴퓨터의 메모리에서만 읽습니다. 저장하거나 AI에 보내지 않습니다. 여섯 항목은 저장된 기록에서 계산하므로 이전 버전의 실행에서도 볼 수 있습니다. 그때 수집하지 않은 그림·실시간 영역·디자인은 비어 있습니다.

### 소스 코드와 함께 보기

`--source`에 프로젝트 폴더를 지정하면 탐색을 시작하기 전에 코드를 한 번 읽습니다. 결과는 보고서와 관리 화면의 ‘소스’ 탭에 나옵니다.

```sh
ade explore http://127.0.0.1:3000 --allow-local --source ../my-service --no-ai
ade explore https://example.com --source ../my-service --source-build 4f2c1ab
```

`--source-build`에는 지금 배포된 서비스를 만든 커밋을 적습니다. 그 뒤로 바뀐 파일이 표시되므로, 코드와 화면이 다를 때 오래된 배포 때문인지 가릴 수 있습니다.

| 항목                    | 내용                                                                                             |
| ----------------------- | ------------------------------------------------------------------------------------------------ |
| 기능과 코드             | 브라우저에서 본 기능의 파일과 줄, 서버 요청, 데이터, 관련 테스트, 마지막 변경                    |
| 코드와 다른 관찰        | 이동하는 주소, 입력 규칙, 접근 권한, 필요한 설정이 코드와 다른 곳. 어느 쪽도 지우지 않습니다.    |
| 코드가 요구하는 조건    | 코드가 여러 설정을 함께 요구하는 컨트롤과 브라우저에서 실험한 결과                               |
| 코드에만 있는 후보      | 브라우저에서 보지 못한 화면과 컨트롤. 필요한 역할이나 플래그를 적고 기능으로 세지 않습니다.      |
| 코드에서 찾지 못한 기능 | 브라우저에서는 봤지만 코드에서 찾지 못한 것                                                      |
| 코드에 적힌 내용        | 화면 주소, 서버 요청과 입력 규칙, 데이터 구조, 테스트. 실제로 확인한 결과가 아니라고 표시합니다. |

- TypeScript와 JavaScript 프로젝트를 읽습니다. 화면은 React, 서버는 Express·Hono·Fastify·Koa와 흔한 형태로 직접 만든 라우터, 데이터 구조는 SQL과 Prisma, 테스트는 Playwright와 Vitest 형식을 이해합니다. Vue나 Svelte 화면은 읽지 못하고 개수만 셉니다.
- 프로젝트의 코드를 실행하지 않습니다. 빌드, 테스트, 의존성 설치, Git 훅도 실행하지 않습니다. 폴더 밖으로 이어지는 링크는 따라가지 않습니다.
- `.env`, 키 파일, `node_modules`, 빌드 결과는 읽지 않습니다. 코드 원문과 폴더의 절대 경로는 저장하지 않고 파일 이름과 줄 번호만 남깁니다.
- 코드에서 읽은 내용은 AI에 보내지 않습니다.
- 코드에 있다는 이유로 숨은 주소를 열거나 권한을 바꾸지 않습니다. 코드가 알려 준 조건은 화면에 이미 보이는 설정으로만 실험합니다.

폴더는 CLI와 Library API로만 지정할 수 있습니다. 관리 화면에서는 결과를 볼 수 있지만 폴더를 지정하지는 못합니다.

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

프로젝트 코드를 함께 읽으려면 `explore`에 `source: { path: '../my-service', build: '4f2c1ab' }`를 더합니다. `build`는 생략할 수 있습니다.

같은 객체의 `pause`, `cancel`, `resume`, `requests`, `resolve`, `list`, `compare`는 CLI 명령과 같은 유스케이스를 호출합니다.

```ts
const summary = agent.requests(run.runId);
for (const request of summary.requests)
    if (request.status === 'Waiting') await agent.resolve(request.id, 'recheck');
const next = await agent.resume({ runId: run.runId });
```

`explore`의 두 번째 인자로 `AbortSignal`을 전달할 수 있습니다. `createAgent({ model, observers, onModelTime })`에서 `ModelProviderPort` 구현체, 커밋 이후 이벤트 구독자, 모델 지연 시간 측정 함수를 바꿀 수 있습니다.

## 결과 읽기

기본 저장소는 `.ade/ade.sqlite`입니다. 같은 폴더의 `<serviceId>/<runId>/` 아래에 다음 파일이 생깁니다.

- `index.html`을 브라우저에서 열면 기능을 검색하고 근거 단계로 필터링할 수 있습니다. 기능 관계와 상태 전이의 연결 노드를 선택해 이동합니다. 행동 기록과 보류 탭에서 실패·정책 사유를 확인합니다. 개입 요청, 역할별 접근 차이, 테스트 데이터와 정리 결과, 복구 기록, Worker별 작업도 볼 수 있습니다. 이전 버전에서 만든 실행에는 이 항목이 수집되지 않았다고 표시됩니다.
- `feature-map.json`은 HTML 속 `script#report-data`와 같은 실행 리비전입니다. `features`에서 `claims`와 `evidenceIds`를 따라가고, `transitions`의 `attemptId`로 실제 시도를 찾습니다. 각 상태의 `template`, `instances`, `path`는 공통 화면 유형·실제 주소·도달 경로입니다.
- `evidence/`에 스냅샷과 선택적 PNG가 있습니다. HTML은 서버 없이 동작합니다. 근거 파일을 함께 보려면 폴더 전체를 이동하세요. 재발행 시 유실·변조된 근거에 `missing`이 표시됩니다.

`Inferred`는 가설, `Discovered`는 UI 발견, `Executed`는 조작 전달, `Observed`는 전후 변화, `Reproduced`는 복원 후 재관찰입니다. `Verified`에는 관찰과 버전이 있는 판정 기준의 PASS가 필요합니다. 기본 탐색은 임의의 서비스에 올바른 동작 기준을 가정하지 않습니다.

## 코드와 검증

| 경로                                                               | 구현 및 테스트                                                           |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------ |
| `packages/contracts`, `packages/application/ports`                 | 런타임 스키마, DTO, 브라우저·저장·분석 계약                              |
| `packages/domain/{knowledge,exploration,scenarios,insight,source}` | 기능 그래프, 정책, 예산, 시나리오, 심층 분석, 소스 연결과 단위 테스트    |
| `packages/application/{orchestration,use-cases,analysis}`          | 상태 지문, 작업 큐, Command 실행, 실행 원장, 모델 검증                   |
| `packages/adapters/{playwright,codex-cli,sqlite,filesystem}`       | 실제 외부 연동 및 인접 계약·통합 테스트                                  |
| `packages/adapters/source`                                         | 프로젝트 코드를 실행하지 않고 읽는 분석기                                |
| `packages/adapters/skydive`                                        | 로그인 창을 앞으로 가져오는 선택적 보조 도구                             |
| `packages/reporting`                                               | 오프라인 HTML, JSON, 트리와 그래프                                       |
| `packages/sdk`, `packages/bootstrap`, `apps/cli`                   | 공개 API, 의존성 주입, Commander 진입점                                  |
| `apps/server`, `apps/web`                                          | 이 컴퓨터 전용 HTTP API와 React 관리 화면                                |
| `benchmarks/fixture-web`, `benchmarks/evaluator`                   | 독립 서비스 네 개와 평가 프로세스 전용 정답·채점기                       |
| `tests/*.test.ts`                                                  | SDK 통합, 실제 SQLite 위의 복구·개입·병렬·비교·서버·소스 시나리오        |
| `tests/e2e`, `tests/benchmark`                                     | 실제 CLI와 Chromium, 관리 화면, 강제 종료, 포털·심층 분석·소스 분석 채점 |

```sh
pnpm typecheck
pnpm lint
pnpm format:check
pnpm build
pnpm check:deps
pnpm test
pnpm e2e
pnpm benchmark
```

`pnpm test`는 Vitest로 단위·통합 테스트를 실행합니다. 기본 테스트는 실제 모델 비용을 발생시키지 않습니다. `pnpm e2e`는 게스트가 접근할 수 있는 85개 기능과 다섯 경로를 검사하고 `.ade/benchmark/<serviceId>/<runId>/benchmark.json`에 점수를 남깁니다. 직원 전용 15개는 접근 차이를 별도 확인합니다. 복구 시나리오 11개는 CLI 프로세스를 실제로 강제 종료하거나 저장을 실패시켜 확인하고 `.ade/benchmark/recovery.json`에 기록합니다. `pnpm benchmark`는 회원 포털에서 직렬·병렬 실행과 회원·직원 로그인 결과를 채점하고, 별도의 전시 준비실 서비스에서 심층 분석(그림 속 도형, 실시간 영역, 복합 조건, 디자인, 최단 경로)을 채점합니다. 소스 코드가 함께 있는 공방 서비스에서는 소스 분석을 채점하고, 같은 서비스를 코드 없이 탐색해 비교합니다. 모두 약 12분이 걸리며 보고서는 `.ade/benchmark/`의 `portal/`, `studio/`, `source/`에 남습니다. 실제 AI를 작게 점검하려면 `ade explore https://example.com --profile test --max-ai 1 --max-actions 2` 실행 후 `run.aiCalls`, `diagnostics`와 `origin: "inference"`인 주장을 함께 확인하세요.

설계 기준과 확장 계획은 [아키텍처 원본](docs/architecture.html), 기술 선택과 9개 패턴, 지원 범위 차이는 [구현 기록](docs/implementation.md)에 정리했습니다.

실제 측정값, 실패 원인과 재실행 ID는 [검증 기록](docs/verification.md)에서 확인할 수 있습니다.
