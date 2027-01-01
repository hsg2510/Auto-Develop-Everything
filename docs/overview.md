# ADE 현재 구조

지금 저장소에 구현된 ADE의 구성을 설명합니다. 사용법은 [README](../README.md), 세부 동작과 한계는 [구현 기록](implementation.md)에 있습니다. [아키텍처 설계서](architecture.html)는 구현 전에 정한 설계이므로 모듈 구조가 이 문서와 다르면 이 문서를 따릅니다.

## ADE가 하는 세 가지 일

| 기능          | 명령                       | 하는 일                                                              | 결과                                      |
| ------------- | -------------------------- | -------------------------------------------------------------------- | ----------------------------------------- |
| 탐색          | `ade explore`, `ade serve` | 처음 보는 웹 서비스를 브라우저로 조작해 어떤 기능이 있는지 찾습니다. | 기능 지도 보고서(HTML, JSON)              |
| QA            | `ade qa run`, `check`      | 개발 중인 앱이 `docs/specs/`의 명세대로 움직이는지 확인합니다.       | 버그 보고서와 남은 일 목록                |
| 프로젝트 준비 | `ade init`                 | 다른 프로젝트에 개발 절차, 스킬, 테스트 환경을 설치합니다.           | 지침과 설정 파일, `package.json` 스크립트 |

세 기능은 하나의 CLI에 있지만 실행 경로는 서로 다릅니다.

### 개발과 CI에서의 QA

개발 에이전트는 화면 동작이 바뀌면 고급 E2E와 브라우저 QA 지원 코드를 함께 갱신합니다.

- 개발 3단계에 `ade project e2e`로 `.ade/qa/`의 정해진 조작과 판정을 실행합니다. `qa sync --e2e`로 최신 상태를 확인합니다.
- 개발 5단계의 `ade qa check --development`는 브라우저를 열지 않습니다. 확인이 남은 QA 항목과 버그 재확인은 `deferred`로 보고합니다.
- CI에서 별도로 `ade qa explore`를 호출합니다. `.ade/browser-qa/index.mjs`가 관찰한 상태와 제안한 행동을 바탕으로 미시도 경로를 탐색합니다. 새 브라우저에서 재현된 위반을 보고서에 남깁니다. 이 보고서는 `qa run`이 갱신하는 명세별 확인 장부와 별도로 보관합니다.

- **탐색과 QA는 엔진이 다릅니다.** 탐색은 모르는 서비스에서 데이터 변경을 최대한 막고, QA는 버려도 되는 환경에서 저장하고 지워 봅니다. 그래서 유스케이스와 브라우저 어댑터를 따로 둡니다. 데이터 계약과 포트, Claude와 Codex 어댑터, 접속 주소 검사는 함께 씁니다.
- **`ade init`은 엔진을 쓰지 않습니다.** `apps/cli` 안에서 파일을 만들고 패키지 관리자를 실행합니다. 브라우저로 탐색하거나 AI를 호출하지 않습니다.
- **개발 절차가 `init`과 QA를 잇습니다.** `init`이 설치한 절차에 따라 명세와 테스트를 쓰면, `ade qa`가 그 명세와 테스트 제목을 읽어 남은 일을 판단합니다.

## 패키지 의존 관계

화살표는 코드를 import하는 방향입니다. 관련 있는 패키지는 한 상자로 묶었습니다.

```mermaid
flowchart TD
    cli["apps/cli<br/>명령 · ade init"]
    server["apps/server<br/>로컬 HTTP API"]
    web["apps/web<br/>관리 화면"]
    bootstrap["bootstrap<br/>구현체 조립"]
    sdk["sdk<br/>공개 진입점"]
    reporting["reporting<br/>HTML · JSON 보고서"]

    subgraph explore["탐색"]
        usecases["use-cases · orchestration"]
        analysis["analysis<br/>모델 제안 검증"]
        exploreDomain["domain<br/>exploration · knowledge<br/>scenarios · insight · source"]
        exploreAdapters["adapters<br/>playwright · source<br/>sqlite · filesystem"]
    end

    subgraph quality["QA"]
        qa["qa · qa-agent · adoption"]
        qualityDomain["domain/quality"]
        qaAdapters["adapters<br/>qa-browser · qa-files<br/>qa-agent-files · qa-sandbox · runtime"]
    end

    models["adapters<br/>claude-cli · codex-cli · model-cli<br/>탐색과 QA가 함께 사용"]
    ports["ports<br/>외부 작업의 인터페이스"]
    contracts["contracts<br/>스키마와 DTO"]

    cli --> bootstrap
    cli --> server
    server --> sdk
    server --> web
    web --> reporting

    bootstrap --> sdk
    bootstrap --> reporting
    bootstrap --> usecases
    bootstrap --> analysis
    bootstrap --> exploreAdapters
    bootstrap --> qa
    bootstrap --> qaAdapters
    bootstrap --> models

    usecases --> exploreDomain
    qa --> qualityDomain

    sdk --> ports
    reporting --> ports
    usecases --> ports
    analysis --> ports
    exploreAdapters --> ports
    qa --> ports
    qaAdapters --> ports
    models --> ports

    exploreDomain --> contracts
    qualityDomain --> contracts
    ports --> contracts
```

`contracts`는 거의 모든 패키지가 직접 사용하므로 화살표를 줄였습니다. `cli`와 `bootstrap`이 `ports`의 타입을 직접 쓰는 관계도 생략했습니다. 정확한 관계는 아래 표에 있습니다.

그림에서 볼 수 있는 규칙은 세 가지입니다.

1. **Domain은 외부 기술을 모릅니다.** 브라우저, 데이터베이스, AI를 직접 부르지 않고 `contracts`와 다른 Domain 패키지만 사용합니다.
2. **Application은 어댑터를 모릅니다.** `ports`에 정의된 인터페이스로만 외부 작업을 요청합니다.
3. **`bootstrap`만 실제 구현체를 고릅니다.** 탐색은 `createAgent`, QA는 `createQaAgent`가 조립합니다.

### 패키지별 역할과 직접 의존

이름 앞의 `@ade/`는 생략했습니다. 의존 항목은 각 `package.json`에 선언된 저장소 내부 패키지입니다.

| 폴더                                 | 패키지               | 역할                                                 | 직접 의존                                                                |
| ------------------------------------ | -------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------ |
| `apps/cli`                           | `cli`                | `ade` 명령과 `ade init`                              | bootstrap, server, ports, contracts                                      |
| `apps/server`                        | `server`             | 이 컴퓨터에서만 접속하는 HTTP API                    | sdk, web, contracts                                                      |
| `apps/web`                           | `web`                | React 관리 화면                                      | reporting, contracts                                                     |
| `packages/bootstrap`                 | `bootstrap`          | 포트에 실제 구현체를 연결                            | sdk, use-cases, analysis, qa, 모든 어댑터, reporting, ports, contracts   |
| `packages/sdk`                       | `sdk`                | 탐색 기능의 공개 API `FeatureMapAgentFacade`         | ports, contracts                                                         |
| `packages/reporting`                 | `reporting`          | HTML과 JSON 보고서 생성                              | ports, contracts                                                         |
| `packages/application/use-cases`     | `use-cases`          | 탐색 시작·재개·중지, 요청 응답, 비교, 보고서         | orchestration, exploration, knowledge, insight, source, ports, contracts |
| `packages/application/orchestration` | `orchestration`      | 다음 작업 선택, Worker 실행, 결과 저장, 복구         | exploration, knowledge, scenarios, source, ports, contracts              |
| `packages/application/analysis`      | `analysis`           | 모델에 보낼 내용과 모델의 제안 검사                  | ports, contracts                                                         |
| `packages/application/qa`            | `qa`                 | QA 실행, 실패 재현, 완료 판정                        | quality, ports, contracts                                                |
| `packages/application/qa-agent`      | `qa-agent`           | 전용 검사의 검증, 등록, 실행                         | ports, contracts, quality, qa                                            |
| `packages/application/adoption`      | `adoption`           | 프로젝트의 ADE 버전 고정, 검사 원본의 복원과 저장    | ports, contracts, quality                                                |
| `packages/application/ports`         | `ports`              | 브라우저·저장소·모델 등 외부 작업의 인터페이스       | contracts                                                                |
| `packages/domain/exploration`        | `exploration`        | 실행 상태, 예산, 권한 정책, 탐색 전략                | contracts                                                                |
| `packages/domain/knowledge`          | `knowledge`          | 기능 지도, 근거, 실행 비교                           | contracts                                                                |
| `packages/domain/scenarios`          | `scenarios`          | 시나리오, 입력값, 필요한 데이터와 만든 데이터        | contracts                                                                |
| `packages/domain/insight`            | `insight`            | 기록에서 화면 스타일, 데이터 종류, 최단 경로 계산    | scenarios, contracts                                                     |
| `packages/domain/source`             | `source`             | 찾은 기능과 프로젝트 코드 연결                       | scenarios, contracts                                                     |
| `packages/domain/quality`            | `quality`            | QA 계획, 판정, 버그 상태                             | contracts                                                                |
| `packages/adapters/playwright`       | `playwright-adapter` | 탐색용 Chromium 조작과 로그인 세션                   | ports, contracts                                                         |
| `packages/adapters/sqlite`           | `sqlite`             | 실행 기록과 명령 저장                                | ports, contracts                                                         |
| `packages/adapters/filesystem`       | `filesystem`         | 근거와 보고서 파일 저장                              | ports, contracts                                                         |
| `packages/adapters/source`           | `source-analyzer`    | 프로젝트 코드를 실행하지 않고 분석                   | ports, contracts                                                         |
| `packages/adapters/model-cli`        | `model-cli`          | AI에 보낼 질문, 답의 형식 검사, 프로세스 격리        | ports, contracts                                                         |
| `packages/adapters/claude-cli`       | `claude-cli`         | Claude Code 실행과 토큰 찾기                         | model-cli                                                                |
| `packages/adapters/codex-cli`        | `codex-cli`          | Codex CLI 실행과 로그인 만료 확인                    | model-cli                                                                |
| `packages/adapters/qa-browser`       | `qa-browser`         | QA용 Chromium 조작과 검사                            | ports, contracts                                                         |
| `packages/adapters/qa-files`         | `qa-files`           | 명세·테스트 제목 읽기, 버그와 QA 결과 저장           | ports, contracts                                                         |
| `packages/adapters/qa-agent-files`   | `qa-agent-files`     | 전용 검사의 폴더와 프로젝트의 `.ade` 읽기와 쓰기     | ports, contracts                                                         |
| `packages/adapters/qa-sandbox`       | `qa-sandbox`         | 생성된 검사 코드를 격리해 실행                       | ports, contracts                                                         |
| `packages/adapters/runtime`          | `runtime`            | 버전별 ADE 설치, 프로젝트에 복사하는 실행기, 앱 기동 | ports, contracts                                                         |
| `packages/contracts`                 | `contracts`          | 실행 중에도 검사하는 데이터 형식                     | 없음                                                                     |

`benchmarks/`에는 평가용 서비스와 채점기가 있습니다. 제품 코드는 이 폴더를 사용하지 않습니다.

허용하는 의존 방향은 [검사 규칙](../scripts/check-deps.ts)이 정하고 `pnpm check:deps`가 확인합니다. 이 검사는 이 문서까지 비교하지 않으므로, 패키지나 의존 관계를 바꾸면 그림과 표도 함께 고칩니다.

## 실행 흐름

### 탐색

```mermaid
flowchart LR
    input["URL 입력"] --> check["입력과 주소 검사"]
    check --> observe["화면 관찰"]
    observe --> choose["할 일 선택<br/>정책·예산 확인"]
    choose --> act["조작"]
    act --> save["결과와 근거 저장"]
    save -->|"할 일이 남음"| observe
    save -->|"끝"| report["HTML · JSON 보고서"]
```

1. `use-cases`의 `StartExplorationHandler`가 입력과 주소를 검사하고 실행 범위를 정합니다. 프로젝트 폴더를 받았으면 코드를 먼저 분석합니다.
2. `orchestration`의 `ExplorationOrchestrator`가 관찰, 선택, 조작, 저장을 반복합니다. 모델은 이름과 순서를 제안할 뿐이고 실행할지는 코드가 정책과 예산으로 정합니다.
3. `BuildReportHandler`가 저장한 기록으로 보고서를 만듭니다.

자세한 순서는 [한 행동이 보고서에 도달하기까지](implementation.md#한-행동이-보고서에-도달하기까지)에 있습니다. `ade serve`의 관리 화면도 같은 유스케이스를 호출합니다.

### QA

```mermaid
flowchart LR
    read["명세·테스트 제목<br/>버그 기록 읽기"] --> retest["열린 버그<br/>다시 확인"]
    retest --> look["남은 항목 확인<br/>(--ai 필요)"]
    look --> verify["실패를 새 브라우저에서<br/>재현"]
    verify --> result["버그 보고서와<br/>남은 일 목록"]
```

`ade qa check`는 브라우저를 열지 않고 첫 단계의 문서만 읽어 남은 일을 알려 줍니다. `--ai`가 없는 `ade qa run`은 열린 버그만 다시 확인하고 나머지는 건너뛴 것으로 기록합니다. 판정 방법은 [개발 중인 프로젝트 QA](implementation.md#개발-중인-프로젝트-qa)에 있습니다.

### 프로젝트 준비

```mermaid
flowchart LR
    plan["기존 파일 확인<br/>바꿀 내용 계획"] -->|"충돌 없음"| write["지침·스킬·설정<br/>파일 쓰기"]
    plan -->|"충돌"| stop["아무것도 쓰지 않고 중단"]
    write --> tools["개발 의존성 설치"]
    tools --> browser["Chromium 설치"]
```

이미 설치된 항목과 `--skip-install`, `--skip-browser`로 미룬 단계는 건너뜁니다. 구현 선택은 [프로젝트 준비](implementation.md#프로젝트-준비)에 있습니다.

## 데이터가 저장되는 곳

`.ade`는 기본 저장 폴더입니다. `.ade/config.json`으로 버전을 고정한 프로젝트에서는 `~/.ade/projects/<키>/data/`가 이 폴더를 대신하고, 프로젝트의 `.ade`에는 Git으로 공유하는 파일만 둡니다. 자세한 위치는 [사용 문서](consumer.md#저장-위치와-환경-변수)에 있습니다.

| 위치                        | 내용                                             | 쓰는 곳              |
| --------------------------- | ------------------------------------------------ | -------------------- |
| `.ade/ade.sqlite`           | 탐색의 실행 상태, 원장, 이벤트                   | `sqlite`             |
| `.ade/<serviceId>/<runId>/` | `index.html`, `feature-map.json`, `evidence/`    | `filesystem`         |
| `.ade/sessions/`            | 로그인 세션                                      | `playwright-adapter` |
| `.ade/qa/<runId>/`          | QA 실행의 `report.md`, `report.json`, 화면 캡처  | `qa-files`           |
| `docs/specs/`               | 사람과 개발 agent가 쓰는 기능 명세               | QA는 읽기만 합니다.  |
| `docs/qa/`                  | 버그 보고서와 확인 기록. 손으로 고치지 않습니다. | `qa-files`           |

## 배포 파일

저장소 안에서는 `@ade/*` 이름의 패키지로 나뉘지만, `pnpm pack:ade`는 필요한 코드를 `auto-develop-everything` 패키지 하나로 묶습니다. 사내 npm registry에는 이 패키지만 게시하며 절차는 [게시 명세](specs/npm-release.md)에 있습니다. 다른 프로젝트에서는 이 이름으로 `createAgent`와 `createQaAgent`를 가져옵니다. 설치 방법은 [다른 프로젝트에서 ADE 사용하기](consumer.md)에 있습니다.
