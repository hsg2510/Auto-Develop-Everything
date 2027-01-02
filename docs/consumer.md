# 다른 프로젝트에서 ADE 사용하기

Node.js 24.22.1 이상, npm, Git과 사내망 연결이 필요합니다. 팀에서는 버전을 Git에 고정해 쓰는 방법을 권장합니다. 배포 파일을 사람끼리 주고받지 않으며 로그인도 필요 없습니다.

## Linux 준비와 실행

전용 QA와 내장 AI는 0.9.0부터 Linux x64와 arm64용 격리 환경을 사용합니다. 사내 registry에 해당 버전이 없다면 아래 [배포 파일 도입 절차](#도입)를 사용하세요.

- Ubuntu에서는 `bubblewrap` 패키지가 제공하는 `/usr/bin/bwrap`과 사용자 네임스페이스가 필요합니다. 네임스페이스를 만들 수 없는 서버나 컨테이너에서는 격리 실행이 거부됩니다. 관리자가 승인한 실행 환경에서 다시 시도하세요. 일반 탐색과 명세 검사는 각각 `--no-ai`와 `qa check`로 사용할 수 있습니다.
- `node .ade/ade.mjs project browser`는 Chromium을 준비합니다. 시스템 라이브러리도 필요하면 `node .ade/ade.mjs project browser --with-deps`를 실행하세요. 이 옵션은 Playwright가 운영체제 패키지를 설치하므로 관리자 권한을 요청할 수 있습니다. 브라우저 경로를 바꾸면 설치와 실행에서 같은 절대 경로를 `PLAYWRIGHT_BROWSERS_PATH`에 지정하세요.
- 탐색과 전용 검사는 화면 없이 실행합니다. 직접 로그인이 필요하면 데스크톱이나 X11 화면 전달을 지원하는 터미널에서 `DISPLAY` 연결을 확인하고 같은 실행 데이터 경로로 `ade resolve <요청 ID> --login`을 실행하세요. 화면을 연결할 수 없으면 `--defer`로 보류할 수 있습니다. 시험용 가상 화면만으로는 사람이 입력할 수 없습니다.
- 전용 검사는 네트워크가 차단된 환경에서 동작합니다. 모델은 공급자 통신에 네트워크가 필요합니다. Claude Code 또는 Codex의 Linux 네이티브 실행 파일과 [AI 인증](#ai-준비)을 별도로 준비하세요. 격리를 만들 수 없으면 인증 정보를 추가해도 해결되지 않습니다.

## 프로젝트에 설치하기

**프로젝트에 처음 도입하는 사람** — 한 번만 실행하고 커밋합니다.

```sh
R=https://artifactory.navercorp.com/artifactory/api/npm/npm-naver/
VERSION=1.2.1
npm exec --yes --registry="$R" --package="auto-develop-everything@$VERSION" -- \
    ade project init --project . --registry-version "$VERSION"
git add .ade && git commit -m "ADE 버전 고정"
```

**새 컴퓨터에서 clone한 사람** — 바로 실행합니다. 첫 실행이 고정한 버전을 사내 registry에서 설치합니다.

```sh
node .ade/ade.mjs --version
node .ade/ade.mjs project browser                # Chromium 설치. 컴퓨터마다 한 번
node .ade/ade.mjs project e2e <폐기용 앱의 주소>  # 고급 E2E 등록과 실행
```

**버전을 올리는 사람** — `node .ade/ade.mjs project update --registry-version <새 버전>`을 실행하고 커밋합니다.

게시된 버전은 `npm view auto-develop-everything versions --registry="$R"`로 확인합니다. 자세한 내용은 [버전과 QA 검사를 Git으로 공유하기](#버전과-qa-검사를-git으로-공유하기)에 있습니다. `package.json`에 직접 설치하거나 `.tgz`를 쓰는 방법은 [선택지](#직접-설치하기-선택)로 남아 있습니다.

## 버전과 QA 검사를 Git으로 공유하기

Git에는 버전 정보, 실행기, 프로젝트 개발 규칙, 고급 E2E와 브라우저 QA 지원 코드의 원본을 둡니다. ADE와 등록본, 실행 기록은 각 컴퓨터의 `~/.ade`에 있습니다. 기본 버전 고정은 AGENTS.md, CLAUDE.md, 개발 스킬, 앱의 코드와 package.json을 바꾸지 않습니다.

### 도입

사내망에 연결된 컴퓨터라면 ADE가 설치돼 있지 않아도 됩니다. 로그인도 필요 없습니다.

```sh
R=https://artifactory.navercorp.com/artifactory/api/npm/npm-naver/
VERSION=1.2.1
npm exec --yes --registry="$R" --package="auto-develop-everything@$VERSION" -- \
    ade project init --project . --registry-version "$VERSION"
node .ade/ade.mjs project browser     # 이 버전에 맞는 Chromium 설치
node .ade/ade.mjs project status      # 버전, 검사 상태, 결과 경로
git add .ade && git commit            # 팀과 공유
```

`--registry-version`은 0.8.0 이상의 정확한 버전만 받습니다. `latest`나 범위는 쓸 수 없습니다. 받은 파일을 registry의 SHA-512와 비교하고, 그 파일로 계산한 SHA-256과 SHA-512를 설정에 적습니다. 결과의 `sha256`이 게시한 사람이 알려 준 값과 같은지 확인하세요.

게시되지 않은 버전만 배포 파일로 도입하세요. 이때는 각 컴퓨터에 배포 파일이 있어야 합니다.

```sh
TGZ=/절대/경로/auto-develop-everything-1.2.1.tgz
npm exec --yes --package="$TGZ" -- ade project init --project . --archive "$TGZ"
```

`.ade/config.json`이 이미 있으면 `init` 대신 `update`를 씁니다. 다른 폴더에 있던 전용 검사를 원본으로 가져오려면 `--from <전용 폴더>`를 붙입니다. `.ade/qa`에 이미 검사나 제외 이유가 있으면 가져오지 않습니다. 설치에 성공한 뒤에만 프로젝트의 파일을 바꿉니다.

| Git에 남는 파일                                     | 내용                                                                   |
| --------------------------------------------------- | ---------------------------------------------------------------------- |
| `.ade/config.json`                                  | 버전, 배포 파일의 SHA-256과 SHA-512, 사내 registry나 찾을 위치         |
| `.ade/ade.mjs`                                      | 고정한 버전을 설치하고 실행하는 프로그램. ADE가 만들며 고치지 않습니다 |
| `.ade/ade.lock.json`                                | npm 의존성의 버전과 무결성 값                                          |
| `.ade/.gitignore`                                   | 허용한 파일만 Git에 남기는 규칙                                        |
| `.ade/develop.md`                                   | 프로젝트 실행 규칙                                                     |
| `.ade/browser-qa/index.mjs`, `browser-qa/lib/*.mjs` | CI 자율 탐색 지원 코드. 작성한 파일만 개별 허용                        |
| `.ade/qa/agent.json`, `checks/*.mjs`, `lib/*.mjs`   | 고급 E2E 원본                                                          |

`.ade/.gitignore`는 파일을 하나씩 허용합니다. 이미 있는 규칙은 그대로 두고 필요한 줄만 끝에 더합니다. 결과의 `ignored`에 파일이 나오면 다른 clone에 들어가지 않는다는 뜻이므로, 알려 준 규칙을 확인하세요. 프로젝트의 `.gitignore`에 `.ade/`가 있으면 그 줄을 직접 지워야 합니다. `prettier`나 `eslint`가 `.ade`를 검사하면 프로젝트의 제외 목록에 `.ade/`를 넣으세요. 형식을 바꾼 `ade.mjs`는 갱신할 때 `--replace`가 필요합니다.

### 새 clone에서 실행

사내 registry로 고정한 프로젝트는 clone한 뒤 바로 실행합니다. `.tgz`를 따로 받지 않습니다.

```sh
node .ade/ade.mjs --version           # 처음 한 번 사내 registry에서 고정한 버전을 설치
node .ade/ade.mjs project browser     # Chromium은 따로 설치
node .ade/ade.mjs project qa <폐기용 앱의 주소>  # 원본 검사를 이 컴퓨터에서 확인하고 등록한 뒤 실행
```

ADE는 자동으로 복원되지만 아래 두 가지는 컴퓨터마다 한 번씩 해야 합니다.

- **Chromium** — 버전마다 필요한 브라우저가 다르고 용량이 커서 `project browser`를 실행할 때만 받습니다. 브라우저는 npm registry가 아니라 Playwright의 배포 서버에서 받으므로 그 주소에 연결할 수 있어야 합니다.
- **QA 초기화** — 등록본은 Git에 없습니다. `project qa`가 실제 앱에서 원본의 정상 통과와 결함 검출을 확인해 등록합니다. 앱을 띄우는 명령과 시험 데이터는 [프로젝트가 정합니다](#전용-검사-실행).

`node .ade/ade.mjs` 뒤에 기존 `ade` 명령을 그대로 붙입니다. 처음 실행할 때 고정한 버전을 `~/.ade/runtime/<버전>/`에 설치하고 다음부터 다시 씁니다. 다른 버전과 전역 `ade`는 바꾸지 않습니다. 실행기는 자신이 있는 프로젝트만 다루며, 상대 경로 인자는 프로젝트 루트를 기준으로 읽습니다.

배포 파일은 아래 순서로 찾고 SHA-256이 설정과 같을 때만 씁니다.

1. 환경 변수 `ADE_ARCHIVE`의 파일. 해시가 다르면 다른 파일을 찾지 않고 끝냅니다.
2. 환경 변수 `ADE_ARCHIVE_DIR`의 폴더. 여러 개는 `:`로 나눕니다.
3. 프로젝트의 `ade.file`과 `ade.search`의 폴더. `~/`와 상대 경로를 쓸 수 있습니다.
4. `~/.ade/archives/`
5. 설정에 `ade.registry`가 있으면 사내 읽기 registry. 받은 파일은 `~/.ade/archives/`에 남깁니다.
6. `ade.registry`가 없으면 `ade.url`의 https 주소. 인증 정보는 보내지 않습니다. 버전을 올릴 때 이 값은 바뀌지 않으므로 새 배포 파일의 주소로 직접 고칩니다.

사내 registry로 고정한 버전은 npm 의존성도 같은 registry에서 받아 잠금 파일의 SHA-512와 비교합니다. 잠금 파일에 공개 npm 주소가 있어도 그곳에 연결하지 않습니다. 다른 주소로 리다이렉트하거나 내용이 다르면 설치하지 않고, 공개 npm이나 `ade.url`로 대신 받지 않습니다. 사용자의 `.npmrc`와 로그인은 쓰지 않습니다. 프록시나 사내 인증서가 필요하면 환경 변수 `NODE_USE_ENV_PROXY=1`, `HTTPS_PROXY`, `NODE_EXTRA_CA_CERTS`를 설정합니다. 배포 파일로 고정한 버전은 전과 같이 사용자의 npm 설정으로 의존성을 받습니다.

배포 파일을 프로젝트 안에 두고 도입하면 `ade.file`에 프로젝트 기준 경로를 적습니다.

설치본이 손상되면 `~/.ade/runtime/.damaged/`에 보관하고 다시 설치합니다. 이름은 같은 버전인데 내용이 다르면 바꾸지 않고 멈춥니다.

### 전용 검사 실행

아래의 `project qa`는 0.10.0에서 지원하는 명령입니다. `project e2e`를 제공하는 버전에서 개발할 때는 [개발 E2E와 CI 브라우저 QA](#개발-e2e와-ci-브라우저-qa)를 따르세요.

```sh
node .ade/ade.mjs project qa 'http://127.0.0.1:3000/#token=<일회용 값>'
```

원본을 작업 폴더로 복원하고, 아직 등록하지 않은 검사는 이 앱에서 정상 통과와 결함 검출을 확인해 등록한 뒤 AI 없이 실행합니다. 등록된 검사는 바로 실행합니다. 구현이 바뀌면 다시 입증하고, 명세가 바뀌면 `incomplete`로 끝납니다. `verdict`와 종료 코드는 [실행](#4-실행)의 표와 같습니다. 앱의 주소는 신뢰할 수 있는 폐기용 앱인지 확인하고 넘기세요.

앱을 띄우는 명령이 있으면 설정에 적고 주소 없이 실행할 수 있습니다.

```json
{ "app": { "command": ["node", "scripts/start-qa-app.mjs"], "timeoutMs": 120000 } }
```

명령은 준비되면 표준 출력에 `{"url":"http://127.0.0.1:3000/"}` 한 줄을 내고 계속 떠 있어야 합니다. ADE는 표준 출력을 보여 주지 않으며, 끝나거나 터미널이 닫히면 자식 프로세스까지 끝냅니다. 표준 오류는 그대로 나오므로 로그인 정보를 쓰지 마세요. 폐기용 데이터는 환경 변수 `ADE_APP_DIR`의 폴더에 두면 끝난 뒤 지워집니다.

### 검사 고치기

```sh
node .ade/ade.mjs qa setup                    # 원본을 draft로 복원하고 작성 자료 준비
# 알려 준 draft에서 검사를 고침
node .ade/ade.mjs qa validate <폐기용 앱의 주소>  # 확인하고 등록
node .ade/ade.mjs project save                # 등록한 검사를 .ade/qa에 저장
git diff -- .ade/qa
```

- 고치던 draft는 `git pull`로 원본이 바뀌어도 그대로 둡니다. 원본으로 되돌리려면 `project restore --discard-draft`를 실행합니다.
- 저장하지 않은 등록본이 있으면 `project qa`는 실행하지 않고 `project save`를 안내합니다.
- 작업하는 동안 원본이 바뀌었으면 `project save`가 멈춥니다. 두 내용을 합치거나 `--replace`를 붙입니다.
- 등록본이 이전 원본이면 `project save`가 멈춥니다. `project qa`로 새 원본을 먼저 등록합니다.
- 되돌리거나 바꾸기 전 내용은 `backups/`에 남습니다.

### 저장 위치와 환경 변수

| 위치                                          | 내용                                     |
| --------------------------------------------- | ---------------------------------------- |
| `~/.ade/runtime/<버전>/`                      | 설치한 ADE. 프로젝트가 함께 씁니다       |
| `~/.ade/archives/`                            | 확인한 배포 파일                         |
| `~/.ade/projects/<폴더 이름-경로 해시>/`      | 한 프로젝트의 등록본과 draft, 실행 기록  |
| `~/.ade/projects/<폴더 이름-경로 해시>/data/` | 탐색 자료, 로그인 상태, 기존 QA의 보고서 |

| 환경 변수         | 뜻                                                                 |
| ----------------- | ------------------------------------------------------------------ |
| `ADE_HOME`        | `~/.ade` 대신 쓸 폴더                                              |
| `ADE_ARCHIVE`     | 설치할 배포 파일                                                   |
| `ADE_ARCHIVE_DIR` | 배포 파일을 찾을 폴더 목록                                         |
| `ADE_QA_HOME`     | 전용 검사를 둘 폴더. 정하면 이전 위치의 등록본을 가져오지 않습니다 |

0.6.0이 `~/.ade/qa-agents/`에 만든 등록본과 draft는 0.7.0에서 처음 실행할 때 복사하고 원래 폴더는 그대로 둡니다. 그 뒤 0.6.0에서 다른 검사를 등록했으면 합치지 않고 그 폴더의 위치를 알립니다. 이전 실행 기록은 복사하지 않습니다. 도입하기 전 `.ade`에 쌓인 탐색 자료도 남아 있으며 `--data-dir .ade`로 읽습니다.

### 버전 올리기

```sh
# 0.8.0 이상으로 고정한 프로젝트
node .ade/ade.mjs project update --registry-version <새 버전>

# 0.7.0 이하로 고정했거나 clone에서 처음 바꾸는 프로젝트. R은 위의 사내 registry 주소
npm exec --yes --registry="$R" --package="auto-develop-everything@$VERSION" -- \
    ade project update --project . --registry-version "$VERSION"

# 게시되지 않은 버전
npm exec --yes --package="$TGZ" -- ade project update --project . --archive "$TGZ"
```

새 버전을 설치한 뒤에만 `.ade`의 파일을 바꿉니다. `git diff -- .ade`로 확인하고 커밋하면 다른 컴퓨터는 `git pull` 뒤 첫 실행에서 새 버전을 설치합니다. 버전이 바뀌면 `project browser`를 다시 실행하세요. `--archive`로 바꾸면 내용이 같은 파일이어도 `registry`와 `integrity`를 지우고 배포 파일로 고정합니다.

설정의 `url`, `search`, `node`와 직접 더한 값은 유지합니다. `url`이 이전 버전의 파일을 가리키면 함께 고치세요. 이전 버전의 설치본은 지우지 않으므로 Git에서 설정을 되돌리면 이전 버전으로 실행됩니다.

## 직접 설치하기 (선택)

`ade init`은 `.ade` 폴더 밖에도 개발 절차와 스킬, 테스트 도구를 설치합니다. 이 절차까지 프로젝트에 넣거나 코드에서 SDK를 불러올 때 사용합니다. 직접 고친 스킬이나 지침이 있으면 앞의 방법을 쓰세요.

```sh
npm install --save-dev --save-exact --registry="$R" "auto-develop-everything@$VERSION"
npx ade init
npx ade qa check
```

게시되지 않은 버전은 `.tgz`를 프로젝트에 복사하고 `npm install --save-dev ./auto-develop-everything-<버전>.tgz`로 설치합니다. 팀이나 CI도 설치하려면 배포 파일을 같은 상대 경로에 둡니다.

## 초기화 결과

### 공통 스킬과 프로젝트 실행 규칙

Codex와 Claude Code는 같은 개발 절차를 쓰고 프로젝트 루트의 `.ade/develop.md`에서 실행 방법을 읽습니다. `ade init`은 파일이 없을 때만 만듭니다. 패키지 관리자, 설치 후 사용할 검사 명령, Python 관련 파일을 확인하며 스크립트 본문이나 환경 변수 값은 복사하지 않습니다. 처음 개발할 때 기존 지침과 CI를 대조해 `확인 필요`로 남은 구조, QA 환경, 안전 제약과 완료 기준을 보완하세요. 변경한 명령도 이 파일에 반영하세요.

팀에서 공유할 때는 `.ade/develop.md`와 생성되거나 변경된 `.ade/.gitignore`를 Git에 포함합니다. Git이 실행 규칙을 제외한다는 경고가 나오면 `git check-ignore -v .ade/develop.md`로 원인을 확인하고 이 파일만 허용하세요. 인증 정보, 임시 파일과 실행 이력은 제외합니다.

기본 `ade project init`과 `ade project update`는 스킬이나 실행 규칙을 설치하지 않습니다. 품질 설정을 보존하면서 공통 스킬을 갱신하려면 [프로젝트 도입 명령](#기존-기능까지-도입하는-방법)을 사용합니다. 기존 `.ade/develop.md`는 그대로 유지하고, 사용자가 직접 고친 스킬 파일은 충돌을 알립니다.

### 설치 위치

`ade init`은 현재 폴더에만 설치합니다. 기존 지침은 유지하고 ADE 절차를 끝에 한 번 추가합니다. 설치 후 프로젝트에서 새 세션을 열어 Codex에서는 `$ade-develop`, Claude Code에서는 `/ade-develop`으로 직접 호출할 수도 있습니다.

| 도구        | 프로젝트 지침 | 스킬                                  |
| ----------- | ------------- | ------------------------------------- |
| Codex       | `AGENTS.md`   | `.agents/skills/ade-develop/SKILL.md` |
| Claude Code | `CLAUDE.md`   | `.claude/skills/ade-develop/SKILL.md` |

두 스킬에 예시 지도, 명세 작성법, 품질 검토 기준, 고급 E2E와 브라우저 QA 지원 코드 작성법, 템플릿을 함께 설치합니다. 팀에서 공유하려면 생성된 지침, 두 스킬 폴더와 `docs/specs/_template.md`를 버전 관리에 포함하세요. 초기화는 전역 설정, 인증 정보와 QA 기록을 변경하지 않습니다. AI를 호출하거나 테스트를 실행하지는 않습니다.

Claude Code는 기본적으로 `CLAUDE.md`가 있으면 `AGENTS.md`를 읽지 않습니다. 기존 지침이 `AGENTS.md`에만 있으면 새로 만드는 `CLAUDE.md`의 첫 줄에 `@AGENTS.md`를 넣어 함께 읽게 합니다. 기존 `CLAUDE.md`나 `.claude/CLAUDE.md`가 있는 프로젝트에는 넣지 않습니다. 이전 버전의 ADE로 초기화해 `CLAUDE.md`가 이미 있다면 `@AGENTS.md`를 직접 추가하세요.

결과 JSON에서 생성한 파일은 `created`, 안내를 추가한 파일은 `updated`, 같은 파일은 `unchanged`로 확인합니다. 자동 갱신 대상 외의 기존 스킬 또는 템플릿 내용이 다르거나 설치 경로에 심볼릭 링크가 있으면 쓰기 전에 중단합니다. 파일을 비교해 충돌을 해결한 뒤 다시 실행하세요. 쓰기 중 권한 오류가 나면 일부 파일은 남을 수 있으며 권한 복구 후 재실행하면 이어서 설치합니다.

## 개발 절차와 코드 지도

1. 예시 지도로 동작을 정하고 `docs/specs/`에 인수 조건을 작성합니다.
2. IOD로 인터페이스를 설계합니다. 새 기능은 전체 설계, 공개 계약 변경은 변경 설계, 내부 수정은 계약 유지 확인을 거칩니다. 스킬의 `assets/design-template.md`와 `references/gof.md`를 사용해 GoF 후보와 선택 근거를 기록하고 구현 진입 조건을 확인합니다.
3. 테스트를 먼저 작성하고 구현합니다. 일반 E2E와 함께 고급 E2E를 작성하고 실행합니다. 화면 동작에 맞게 CI용 관찰·행동·판정 코드도 갱신합니다.
4. 품질 검사와 리팩토링 후 테스트를 실행합니다.
5. `ade qa check --development`로 정적 검사를 합니다. 브라우저 QA는 CI가 지정한 시점에만 실행합니다.
6. 버그를 고치고 회귀 테스트로 남깁니다. CI의 재확인은 대기 항목으로 보고합니다.
7. 검사와 테스트가 끝나면 `npx ade code-map --development`로 명세, 구현 파일과 테스트를 연결하는 `docs/code-map.html`을 갱신합니다. 프로젝트에 전용 지도 생성기가 있으면 그 절차를 유지합니다.

기본 지도 생성은 AI를 사용하지 않습니다. `npx ade code-map --ai`는 기능 제목과 인수 조건 제목만 선택한 공급자에 보내 설명을 추가합니다. QA 판정이 준비되지 않았거나 설명 생성이 실패하면 기존 지도를 보존합니다. 테스트 제목 대조만으로 실행 결과를 보장할 수 없으므로 프로젝트 테스트를 별도로 실행하세요.

AI 공급자는 `--provider claude` 또는 `--provider codex`, 환경 변수 `ADE_AI_PROVIDER`, 기본값 Claude 순으로 정합니다. 실패하더라도 다른 공급자로 바꾸지 않습니다. AI QA 중단이나 누락이 있으면 보고서와 실패 종료 코드를 확인하세요.

기존 프로젝트에서도 새 패키지를 설치하고 `npx ade init`을 실행합니다. 이전 배포본의 원본으로 확인된 스킬 파일은 자동 갱신됩니다. 사용자 수정본과 충돌하면 파일을 비교한 후 합쳐야 합니다.

## 프로젝트별 품질 설정 이관

`ade init`은 JavaScript·TypeScript 프로젝트의 파일과 패키지 선언을 읽습니다. 공통 타입 엄격도와 함수 복잡도 기준은 설정 파일에 유지합니다. 검사할 소스와 테스트 위치, React 적용 범위는 분석 결과로 정합니다.

프로젝트 루트에서 실행합니다. 고정 실행기를 쓴다면 `ade` 대신 `node .ade/ade.mjs`를 쓰세요.

```sh
ade quality check
ade quality sync
git diff
ade quality check
```

- 설계 단계에서는 `check`로 현재 설정을 읽습니다. 종료 코드 0은 관리 범위가 최신이라는 뜻입니다. 1이면 JSON의 `files`에서 갱신할 파일을, `error`에서 오류 원인을 확인합니다. `detected`는 감지한 구조이고 `layout`은 팀의 선택을 반영한 결과입니다.
- 소스·테스트를 추가하거나 옮기거나 삭제하면 첫 테스트 전에 `sync`를 실행합니다. 프레임워크 선언을 바꿔도 같은 절차를 따릅니다. 수정하지 않은 생성 설정과 관리 스크립트를 갱신하고 누락된 의존성을 선언합니다. 자동 설치는 하지 않습니다. `installRequired`가 참이면 팀의 설치 절차와 잠금 파일을 확인하세요.
- `manual`에 표시된 사용자 설정과 스크립트는 보존합니다. 품질 검사와 완료 시점에는 `check`를 다시 실행합니다. 대표 파일에 `tsc --listFilesOnly`, `eslint --print-config <파일>`, `vitest list --filesOnly`, `playwright test --list`로 실제 범위를 확인하세요. 품질 설정 파일이 없는 기존 프로젝트는 기존 도구의 설정에서 직접 이관합니다.

`.ade/quality.json`과 생성한 설정은 Git으로 공유합니다. 생성 설정을 직접 편집하면 덮어쓰기를 거부합니다. 팀의 수정 내용을 보존한 뒤 경로 선택을 `overrides`로 옮기고 생성본을 복원하세요. 팀이 직접 관리할 파일은 `managed`에서 해당 항목만 제거하고 직접 갱신합니다.

`overrides`에는 `source`, `react`, `unitTests`, `e2eTests`, `exclude`를 폴더 배열로 지정할 수 있습니다. 지정한 항목은 감지 목록을 대체합니다. 예를 들어 `"e2eTests": ["tests/e2e", "browser"]`는 두 폴더를 Playwright에 배정하고 Vitest에서 제외합니다. 프로젝트 안의 상대 폴더명만 허용하며 와일드카드, 상위 폴더와 심볼릭 링크는 거부합니다.

## Vitest와 Playwright

`package.json`이나 JavaScript·TypeScript 소스, `tsconfig.json`이 있는 프로젝트에서 `ade init`을 실행하면 Vitest와 @playwright/test를 개발 의존성에 추가하고 프로젝트의 Playwright 버전에 맞는 Chromium을 준비합니다. 첫 실행에는 다운로드가 필요할 수 있습니다. 빈 폴더라면 개발 절차만 설치합니다.

| 실행 명령                             | 새 프로젝트의 동작                                                          |
| ------------------------------------- | --------------------------------------------------------------------------- |
| `npm run test:unit` 또는 `npm test`   | Vitest로 단위 테스트를 한 번 실행합니다. e2e 폴더는 제외합니다.             |
| `npm run test:e2e` 또는 `npm run e2e` | Playwright로 분석한 E2E 경로의 테스트를 Chromium에서 실행합니다.            |
| `npx ade init --skip-browser`         | 패키지는 설치하고 Chromium 설치는 미룹니다.                                 |
| `npx ade init --skip-install`         | 설정과 의존성 선언만 작성합니다. 패키지와 브라우저를 다운로드하지 않습니다. |

pnpm 프로젝트에서는 `pnpm run test:unit`과 `pnpm run test:e2e`를 사용합니다. 브라우저 설치가 실패하면 원인을 해결한 뒤 `ade init`을 다시 실행하세요. 브라우저 캐시는 여러 프로젝트에서 공유될 수 있습니다.

새 TypeScript 프로젝트에서는 `vitest.config.mts`와 `playwright.config.ts`, `tests/unit/ade.test.ts`와 `tests/e2e/ade.spec.ts`를 생성합니다. JavaScript 프로젝트에는 같은 이름의 .mjs 파일을 사용합니다. 단위 예제는 중복 제거를 확인하고 브라우저 예제는 서버 없이 체크박스를 클릭합니다. 예제가 통과하면 테스트 도구가 작동하는 것입니다. 앱 동작을 검증하려면 실제 코드와 테스트용 앱에 맞게 예제를 바꾸고 테스트 제목에 명세의 인수 조건 ID를 넣으세요.

새 Vitest 설정은 다른 작업 사본의 테스트가 섞이지 않도록 프로젝트 루트의 `.claude/worktrees/`, `.worktrees/`, `worktrees/`를 제외합니다. 기존 실행 스크립트와 도구 버전은 유지합니다. 기존에 별도 설정이 있는 실행기는 해당 설정과 테스트를 그대로 사용합니다. Vite 설정이 있으면 새 Vitest 설정으로 가리지 않습니다. 기존 tsconfig가 src만 포함해도 테스트를 린트할 수 있도록 테스트와 설정 파일을 포함하는 `tsconfig.ade-tests.json`을 만들고 새 typecheck 명령에 연결합니다. 이 파일이 이미 사용자 소유이면 `tsconfig.ade-tests-managed.json`을 사용합니다. 기존 ESLint 설정을 쓰는 프로젝트는 해당 설정이 테스트 경로를 포함하는지 확인하세요.

## TypeScript 자동 설정

현재 폴더에 `tsconfig.json`이 있거나 `package.json`의 dependencies 또는 devDependencies에 typescript가 있으면 자동으로 설정합니다. 하위 폴더를 포함해 `.ts`, `.tsx`, `.mts`, `.cts`, `.vue` 소스만 있어도 적용합니다. Vue 파일은 포맷 대상에 포함합니다. Vue 컴포넌트의 타입 검사는 루트에 `vue-tsc`가 선언돼 있어야 하며, 없으면 안내를 출력합니다. 선언 파일, 숨김 폴더, node_modules, dist, build, coverage 등은 감지에서 제외합니다. JavaScript 전용 프로젝트는 아래 TypeScript 품질 설정을 생략합니다.

- `tsconfig.json`이 없으면 strict, noEmit, noUncheckedIndexedAccess, exactOptionalPropertyTypes를 포함하는 설정을 만듭니다. `allowUnreachableCode`와 `allowUnusedLabels`를 끕니다. TypeScript 5.6 이상을 확인할 수 있으면 `noUncheckedSideEffectImports`도 켭니다. 구버전이나 버전을 확인할 수 없는 선언은 유지하고 해당 옵션을 생략합니다. CSS 등 번들러가 처리하는 파일을 불러올 때는 해당 도구의 타입 선언을 포함하세요.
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

`init`은 소스를 자동 수정하지 않습니다. 초기화 후 프로젝트에 맞는 패키지 관리자로 `check`와 기존 테스트를 실행하고, 개발 중 명세 상태는 `ade qa check --development`로 확인하세요.

### React 및 Next.js

TypeScript 프로젝트 루트와 하위 패키지의 `package.json`에서 dependencies, devDependencies, peerDependencies를 확인합니다. `react` 또는 `react-dom`이 있으면 새 tsconfig의 JSX 변환을 `react-jsx`로 설정합니다. `next`가 있으면 Next.js용 TypeScript 플러그인도 등록합니다. TSX 파일만으로는 React로 판단하지 않습니다. 모노레포에서 앱마다 기술 스택이 다르면 각 앱의 설정을 확인하세요.

- 새 ESLint 설정에는 `eslint-plugin-react-hooks`의 flat 추천 규칙을 적용합니다. `.tsx`와 사용자 정의 Hook이 있는 `.ts`, `.mts`, `.cts`도 검사합니다. 조건부 Hook 호출과 Effect 의존성 누락 등을 확인하며, 기본 lint는 경고도 실패로 처리합니다.
- React와 타입 선언은 앱이 관리합니다. Next.js의 `next-env.d.ts`는 생성 파일이므로 기본 린트에서 제외합니다. 기존에 선언한 Hooks 플러그인의 버전을 7 이상으로 확인할 수 없으면 버전을 보존하고 추천 규칙을 자동 추가하지 않습니다.
- 사용자 ESLint 설정이 있으면 보존하고 확인할 항목을 표준 오류에 안내합니다. 기존 설정을 직접 병합할 때는 실제 컴포넌트와 Hook 파일 각각에 `eslint --print-config <파일>`을 실행해 `react-hooks/rules-of-hooks`와 `react-hooks/exhaustive-deps`가 켜져 있는지 확인하세요. 기존 lint와 check 스크립트가 검사 경로와 경고를 빠뜨리지 않는지도 확인하세요.

### TypeScript 파일별 검사 기준

새 ESLint 설정은 타입 기반 strict·stylistic, Unicorn, Vue 추천 규칙과 Prettier 호환 설정을 사용합니다. 함수별 상한은 다음과 같습니다.

| 파일                                           | 복잡도 | 중첩 깊이 |   문장 수 |     줄 수 | 매개변수 |
| ---------------------------------------------- | -----: | --------: | --------: | --------: | -------: |
| 분석으로 정한 제품 코드                        |     10 |         3 |        12 |        30 |        5 |
| 그 밖의 일반 TypeScript 코드                   |     15 |         4 | 제한 없음 |        30 |        5 |
| 테스트(`*.test.*`, `*.spec.*`, `__tests__/**`) |     23 |         5 | 제한 없음 | 제한 없음 |        6 |

선언 파일과 `tests/`, `testing/`, `temp/`의 보조 파일은 제품 코드용 함수 상한에서 제외합니다. 함수 줄 수는 빈 줄과 주석을 빼고 셉니다. 클래스는 빈 줄을 포함하고 주석 전용 줄만 제외해 500줄까지 허용합니다. 모듈 해석 조건은 프로젝트에 맞게 정하세요.

기존 설정이나 도구 버전이 있으면 위 기준이 자동으로 적용되지 않을 수 있습니다. `tsc --showConfig`와 `eslint --print-config src/index.ts`로 실제 설정을 확인하세요. 파일 경로는 프로젝트에 맞게 바꾸세요.

새 설정은 타입 전용 import·export와 디버거, 중복 import를 검사합니다. 제품 코드 경로에서 안전하지 않은 타입 단언과 `void`로만 무시한 Promise를 추가로 검사합니다. 테스트 파일과 `tests/`, `__tests__/`에는 이 두 가지 강화 규칙을 적용하지 않으며 `it.only`, `test.only`, `describe.only`를 막습니다. 전역 접근 제한과 패키지별 의존 방향은 프로젝트의 실제 경계를 확인한 뒤 설정하세요.

## 실행 중인 앱 탐색

브라우저를 사용하는 기능에는 Chromium이 필요합니다. 프로젝트에서 다른 버전의 Playwright를 사용 중이어도 ADE와 같은 버전으로 브라우저를 설치합니다. 아래 예시는 폐기 가능한 로컬 테스트 앱이 3000번 포트에 떠 있다고 가정합니다.

```sh
npx playwright@1.66.1 install chromium
npx ade explore http://127.0.0.1:3000 --allow-local --no-ai --profile quick
npx ade serve
```

탐색 결과 JSON에서 HTML과 JSON 보고서 경로를 확인합니다. 관리 화면은 serve가 출력한 주소로 열고 접속 토큰이 담긴 주소는 공유하지 마세요. `.ade/`의 실행 데이터와 인증 정보는 Git에서 제외하고, 설정과 검사 원본만 파일별로 허용하세요. 공개 URL 탐색은 기본적으로 화면 정보를 모델에 보낼 수 있습니다. 전송을 끄려면 `--no-ai`를 사용하세요.

## 기능 명세와 테스트 연결

1. 초기화로 만든 `docs/specs/_template.md`를 프로젝트의 `docs/specs/`에 새 파일명으로 복사합니다. 기능 ID, 코드 경로, 인수 조건을 앱에 맞게 고칩니다.
2. JavaScript 또는 TypeScript 테스트의 `it` 또는 `test` 제목에 인수 조건 ID를 넣고 프로젝트의 테스트를 실행합니다.
3. E2E를 작성하는 단계에서 고급 E2E도 작성하고 실행합니다. 처음 등록하려면 화면 명세에 `route`와 `status: ready`가 필요합니다. 등록 전에 명세의 기대 동작과 근거를 확인합니다.
4. `ade qa check --development`로 누락된 테스트와 명세 오류를 확인합니다. `deferred`는 CI가 확인할 항목입니다. 통과로 세지 않습니다. 테스트 실행 여부는 별도로 확인하세요.
5. 개발 검사가 끝나면 `ade code-map --development`로 지도를 갱신합니다. 명세가 없거나 모두 초안이면 정적 검사만으로 완료를 선언할 수 없습니다.

## 개발 E2E와 CI 브라우저 QA

기존 0.10.0 사용자는 1.0.0 이상으로 갱신하고 공통 스킬도 함께 갱신해야 합니다.

**개발 단계**에서는 `.ade/qa`의 고급 E2E를 단위·일반 E2E 테스트와 함께 관리합니다. `ade project e2e <주소>`로 입증·등록·전체 실행을 하고 `ade qa sync --e2e`로 다시 확인합니다. 검사가 없는 QA 항목과 질문은 `deferred`에 남고, 이미 작성한 검사의 실패나 입증 만료는 해결해야 합니다. `ready`는 실행과 정적 검사에서 각각 확인합니다. 원본과 같고 입증이 유효한 검사에서 `covers`의 조건 ID와 검사 제목의 `BUG-XXXXXXXX`를 E2E 테스트로 인정합니다. 개발 검사, 전체 검사와 코드 지도가 같은 등록본을 읽습니다. 지정한 `--agent-home`과 `--agent-name`은 각 명령에 동일하게 붙이세요. 테스트가 존재해도 최근 실행의 성공 여부는 따로 확인해야 합니다.

`ade qa sync --e2e`에서 원본과 등록본이 다르면 `current: false`가 됩니다. 원본이 바뀌면 `ade project e2e <주소>`로 등록합니다. 등록본에만 변경이 있으면 내용을 확인하고 `ade project save`로 원본에 반영하세요.

**CI 단계**에서만 폐기용 앱을 띄우고 다음 명령을 호출합니다. CI 구성과 일정은 프로젝트가 정합니다. 개발 스킬은 탐색기를 실행하지 않습니다.

```sh
node .ade/ade.mjs qa explore "$TEST_URL" --max-steps 100 --max-duration-ms 300000
```

개발할 때 `.ade/browser-qa/index.mjs`에 `starts`, `allow`, `invariants`, `observe`, `actions`, `judge`를 작성합니다. 상태에 따라 안전한 행동만 반환하세요. 예제는 설치한 스킬의 `references/browser-qa.md`에 있습니다. `.ade/.gitignore`에서 `!/browser-qa/`, `!/browser-qa/index.mjs`와 필요한 `lib` 파일만 각 이름으로 허용합니다. 이력과 보고서, 인증 정보는 커밋하지 않습니다. CI에서 탐색 이력을 이어 쓸 때는 `browser-qa-history`만 보존합니다.

CI에서는 종료 코드와 표준 출력의 JSON을 함께 확인합니다. `passed`는 0, 새 브라우저에서 재현한 `failed`는 1, 시간 초과·도중 중단·의심만 남은 `incomplete`는 2입니다. 설정 오류는 종료 코드 1이며 판정 JSON이 없습니다. 단계 한도를 채운 실행은 통과해도 `untried`가 남을 수 있습니다.

기존 `ade qa run`은 명세 기반 QA 장부의 버그를 재확인합니다. 새 명세 항목을 조사하려면 `--ai`로 명세와 화면 텍스트를 외부에 전송할 권한이 필요합니다. 자율 탐색 보고서는 이 장부와 별도입니다. 두 명령 모두 개발 절차에서 자동으로 실행하지 않습니다.

## 고급 E2E 작성과 기존 명령

프로젝트의 명세, 코드, 위험, 기존 테스트를 읽고 **그 프로젝트에만 맞는 검사 코드**를 만들어 관리합니다. 화면의 실제 상태(입력값, 비활성 버튼, 조합된 문장)와 앱의 API 데이터를 명세와 비교합니다. 개발자가 직접 작성하거나 개발 에이전트에게 맡기고, 등록한 뒤에는 AI 없이 실행합니다. 아래는 기존 명령으로 관리하는 방법입니다. macOS 또는 격리를 지원하는 Linux에서 실행합니다.

`docs/specs/`에 `status: ready`이고 `route`가 있는 명세가 필요합니다. 앱은 버려도 되는 데이터로 띄우세요. 검사가 실제로 화면을 조작합니다.

### 1. 준비

```sh
npx ade qa setup --project .
```

프로젝트를 읽어 `~/.ade/projects/<프로젝트>/`에 작성 자료(`brief/`)와 작성할 자리(`draft/`)를 만듭니다. **프로젝트의 파일은 바꾸지 않습니다.** 위치는 `--agent-home <폴더>`나 환경 변수 `ADE_QA_HOME`으로, 이름은 `--agent-name <이름>`으로 정합니다. 여러 작업 사본에서 같은 검사를 쓰려면 이름을 지정하세요. 바꾼 위치와 이름은 뒤의 명령에도 똑같이 붙입니다.

### 2. 작성

둘 중 하나를 고릅니다.

- **로컬 코딩 에이전트가 작성** — 프로젝트를 연 Claude Code나 Codex에 아래처럼 요청합니다.

    > `npx ade qa setup --project .`이 알려 준 brief.md와 GUIDE.md를 읽고, 관련 코드와 테스트를 확인한 뒤 draft에 전용 검사를 작성해. `npx ade qa validate --project . <앱 주소>`가 등록에 성공할 때까지 고쳐. 판정을 느슨하게 하거나 결함을 지워서 통과시키지 말고, 앱이 명세와 다르면 알려 줘. 프로젝트의 파일은 바꾸지 마.

- **ADE가 공급자에게 맡김** — `npx ade qa setup --project . <앱 주소> --ai`가 작성, 검증, 수정, 등록을 이어서 합니다. 명세와 관련 코드를 공급자에게 보내므로 [AI를 준비](#ai-준비)하고 전송을 허용한 프로젝트에서만 쓰세요. 기능마다 세 번까지 고칩니다. 하나라도 끝내지 못하면 등록하지 않고 종료 코드 1로 끝납니다.

### 3. 검증과 등록

```sh
npx ade qa validate --project .                          # 앱 없이 형식, 근거, 예시 확인
npx ade qa validate --project . http://127.0.0.1:3000    # 앱에서 확인하고 등록
```

다음을 모두 만족해야 등록합니다. 하나라도 어긋나면 쓰던 버전이 그대로 남습니다.

- 정답의 근거가 명세의 문장과 일치합니다. 구현 코드는 근거로 받지 않습니다.
- 정상 예시는 통과하고, 틀린 예시와 비어 있는 관찰은 거부합니다.
- 실제 앱에서 통과하고, 프로그램이 넣은 결함마다 해당 조건의 위반을 찾아냅니다.
- 쓰던 검사가 지키던 조건을 이유 없이 잃지 않습니다.

### 4. 실행

```sh
npx ade --data-dir /tmp/ade-data --progress qa run --project . 'http://127.0.0.1:3000/#token=<일회용 값>' --agent
```

`--agent`가 없으면 기존 QA가 그대로 실행됩니다. 주소의 해시는 방문마다 브라우저가 처음 들어갈 때만 쓰고 보고서, 로그, 검사 코드에 남기지 않습니다. 검사마다 새 브라우저로 들어가므로 해시의 값은 실행이 끝날 때까지 여러 번 쓸 수 있어야 합니다. 비밀번호로 로그인하면 `ADE_LOGIN_ID_<역할>`과 `ADE_LOGIN_SECRET_<역할>`을 사용하세요.

| `verdict`    | 종료 코드 | 뜻                                                                  |
| ------------ | --------: | ------------------------------------------------------------------- |
| `passed`     |         0 | 등록된 검사가 모두 통과했고 확인하지 않은 조건이 없습니다           |
| `failed`     |         1 | 명세와 다른 곳을 찾았고 새 브라우저에서도 같았습니다                |
| `incomplete` |         1 | 검사가 없는 조건, 오래된 검사, 끝까지 실행하지 못한 검사가 있습니다 |

보고서는 전용 폴더의 `runs/<실행 ID>/`에 남습니다. `--data-dir`을 프로젝트 밖으로 지정하면 `<data-dir>/qa/<실행 ID>/`에도 같은 파일이 생깁니다. `--only <검사나 조건 ID>`, `--workers`, `--max-duration-ms`를 쓸 수 있습니다.

### 5. 유지

```sh
npx ade qa sync --project .                             # 할 일이 있으면 종료 코드 1
npx ade qa sync --project . http://127.0.0.1:3000       # 구현만 바뀐 검사를 AI 없이 다시 입증
npx ade qa sync --project . http://127.0.0.1:3000 --ai  # 명세가 바뀐 검사까지 다시 작성
```

구현이 바뀌면 `run --agent`도 결함 검출을 다시 확인한 뒤에만 통과로 셉니다. 명세가 바뀐 검사는 실행하지 않고 `stale`로 알립니다.

생성된 검사 코드는 격리된 프로세스에서 실행합니다. 파일, 네트워크, 다른 프로그램, 환경 변수를 쓸 수 없고 정해진 조작과 조회만 요청할 수 있습니다. 격리할 수 없는 운영체제에서는 실행하지 않습니다.

## AI 준비

`ade explore`, `ade qa run --ai`, `ade qa setup --ai`, `ade qa sync --ai`, `ade code-map --ai`는 기본으로 Claude Code에 묻습니다. macOS 또는 Linux에서 [Claude Code](https://code.claude.com/docs)를 설치하고 `claude setup-token`으로 발급한 토큰을 ADE를 실행할 폴더의 `.env.local`에 적으세요.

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

### 구조화된 단일 요청

패키지 루트에서 `askStructured`와 `StructuredRequest` 타입을 가져온다. 기본 공급자는 Claude다. Codex를 쓰려면 `provider: 'codex'`를 지정한다. 설치한 공급자 CLI로 입력과 스키마를 전송하므로 승인된 데이터만 사용한다. 이 호출은 실행 기록이나 브라우저 세션을 생성하지 않는다.

```js
import { askStructured } from 'auto-develop-everything';

const result = await askStructured({
    input: '이 기능의 이름을 정해 주세요. 주문 내역을 날짜별로 보여 줍니다.',
    schema: {
        type: 'object',
        properties: { title: { type: 'string' } },
        required: ['title'],
        additionalProperties: false,
    },
});
```

모든 속성을 필수로 지정한 객체와 문자열, 문자열 열거형을 지원한다. 응답이 스키마와 다르거나 격리, 인증, 호출에 실패하면 요청을 거부한다. 다른 공급자에 다시 보내지 않는다. 이 함수와 아래 오프라인 선언은 1.2.0부터 지원한다.

## 기존 기능까지 도입하는 방법

1.1.0 이상 CLI의 `project init`과 `project update`는 버전 고정 뒤 화면과 검사, 품질 파일 개수를 안내한다. 같은 명령에 `--onboard`를 더하면 아래 적용 단계까지 진행한다. 버전 고정은 독립적으로 완료되므로 도입 도중 충돌을 해결한 뒤 바로 다시 시도할 수 있다. 1.0.0에서 올릴 때는 먼저 버전을 갱신하고 새 실행기에서 `node .ade/ade.mjs project onboard --check`를 실행한다.

```sh
ade project onboard --check
ade project onboard
ade project onboard --check
```

점검은 저장소에 쓰지 않고 계획과 남은 과제를 JSON으로 반환한다. 미적용이나 미완료면 점검 종료 코드는 1이다. 적용 모드의 0은 파일 작업 성공이다. `evidence.missing`은 일반 E2E와 고급 E2E 카드 양쪽에 없는 e2e 조건이다. `complete-develop`은 팀의 실행 규칙을 보완하라는 뜻이다. `configured`는 파일과 계약 준비 상태이며 실제 통과 여부는 고급 E2E 실행 결과와 CI가 각각 판단한다.

공통 스킬과 없는 실행 규칙을 준비한다. 알려진 이전 원본만 교체하며 팀에서 고친 스킬은 직접 병합한다. 경로가 확정된 ready 화면에는 탐색 시작 예제를 만들며 예제는 미완료로 표시한다. 빈 자리에는 검토된 `index.mjs`와 선택적인 `lib/*.mjs`를 `--browser-source <폴더>`로 제공할 수 있다. macOS 또는 Bubblewrap이 동작하는 Linux에서 격리된 카드 검증을 거친다. 브라우저를 열거나 AI를 호출하지 않는다.

기존 품질 설정과 의존성은 보존한다. 경로와 내용의 지문은 링크 대상, 비밀 파일, 숨김 폴더와 생성물을 제외한다. 관리 설정은 `ade quality check` 계획을 검토하고 이관한다. 팀 설정은 실제 TS 파일 목록과 적용 옵션, ESLint 규칙, 테스트 수집 범위를 비교한다. 개발 에이전트가 기존 기능까지 맞춤 검사를 보완하는 절차는 공통 스킬의 '도입과 버전 갱신 직후'를 따른다.

### 정적 HTML과 오프라인 문서 점검

웹 서버에서 제공하는 `/help/map.html` 같은 주소는 다른 화면과 마찬가지로 탐색 시작 경로에 포함한다. 서버를 거치지 않고 파일로 여는 화면은 `.ade/onboard.json`에 별도로 선언한다. 예를 들어 다음 선언은 명세의 `DOC-MAP` 화면을 일반 Playwright 시험과 연결한다.

```json
{
    "version": 1,
    "offlineScreens": [
        {
            "id": "DOC-MAP",
            "route": "/help/map.html",
            "document": "docs/map.html",
            "test": "tests/e2e/map.spec.ts"
        }
    ]
}
```

- `id`와 `route`는 ready 명세와 일치해야 한다. 문서와 시험은 프로젝트 상대 경로로 지정한다. 외부 주소, 상위 경로와 심볼릭 링크는 허용하지 않는다.
- 명세에 `검증: e2e` 조건이 하나 이상 있어야 한다. 지정한 시험 파일에서 해당 조건 ID를 모두 활성 E2E 제목으로 확인한다. 문서, 시험과 선언을 Git에서 공유한다. `.ade/.gitignore`에서는 필요할 때 `!/onboard.json` 한 줄만 추가한다.
- `project onboard --check`의 `features`에는 모든 화면이 남고 `routes`에는 서버 화면만 들어간다. `offlineScreens`에는 별도로 확인할 문서와 시험이 나온다. 선언을 확인할 수 없으면 쓰기 전에 중단한다. 점검은 시험을 실행하지 않으므로 실제 통과 여부는 별도로 확인한다.
