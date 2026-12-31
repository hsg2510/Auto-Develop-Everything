# 프로젝트 전용 QA agent 인터페이스 설계

- 관련 명세 [QA-AGENT](../specs/qa-agent.md)
- 설계 수준과 선택 이유 — 전체. 생성된 코드의 실행, 저장소 밖의 상태, 작성용 AI 연동이 새로 생긴다.
- 구현 진입 판정 — **진입 가능**

## 전체 흐름

```text
setup ─ 명세·코드·테스트를 읽어 brief와 draft 준비
  └ 작성: 로컬 코딩 에이전트가 draft를 직접 작성 │ --ai가 공급자에게 작성을 맡김
validate ─ 봉인(복사) → 근거 대조 → 예시로 판정 확인 → 실제 앱에서 정상·결함 확인 → 등록
run --agent ─ 등록본을 AI 없이 실행 → 바뀐 구현은 재입증 → 판정
sync ─ 변경 분류 → 재입증 또는 다시 작성할 목록
```

판정은 세 가지를 분리해 독립성을 지킨다.

1. `observe`는 화면과 API를 읽어 JSON만 남긴다. `judge`는 다른 프로세스에서 그 JSON만 받는다. 앱에 접근하거나 관찰 중에 저장한 값을 쓸 수 없다.
2. 기대값의 근거는 명세의 문장이나 확인된 예시에서 그대로 인용한다. 프로그램이 원문을 대조하고 구현 파일은 거부한다.
3. 결함은 선언으로 적고 프로그램이 넣는다. 실제로 화면이나 응답이 달라졌는지, 검사가 해당 조건의 위반을 보고했는지 모두 확인한다. 실행 오류는 검출로 세지 않는다.

## 인수 조건과 호출 계약

| 인수 조건 ID | 호출자 → 책임 모듈                     | 공개 진입점과 타입 선언 위치                                      | 검증 방법                                 |
| ------------ | -------------------------------------- | ----------------------------------------------------------------- | ----------------------------------------- |
| 01, 02       | CLI → qa-agent → AgentStorePort        | `QaAgentWorkshop.setup`, `packages/application/ports/qa-agent.ts` | 임시 프로젝트의 전후 파일 비교            |
| 03, 04       | qa-agent → quality, CheckHostPort      | `cardProblems`, `sampleProblems`, `packages/domain/quality`       | 결정표를 단위 테스트로 확인               |
| 05–08        | qa-agent → Prover → 브라우저·격리 포트 | `QaAgentWorkshop.validate`                                        | 포트 대역으로 결과별 등록 여부 확인       |
| 09–13, 22    | qa-agent → AgentRunner                 | `QaAgentWorkshop.run`                                             | 포트 대역으로 판정과 갱신 확인            |
| 14, 25       | qa-sandbox                             | `CheckHostPort`                                                   | 실제 격리 프로세스에서 금지된 동작 시도   |
| 15–17        | qa-browser                             | `InspectingBrowserPort`                                           | 실제 Chromium과 시험용 서버               |
| 18           | qa-agent → TargetGuard                 | `admit`                                                           | 원격 주소 거부                            |
| 19           | qa-agent → QaAuthorPort                | `QaAgentWorkshop.write`                                           | 작성자 대역의 실패와 수정, 모델 응답 계약 |
| 20, 21       | qa-agent → quality                     | `QaAgentWorkshop.sync`                                            | 변경별 분류와 종료 코드                   |
| 23, 24       | CLI                                    | `ade qa run [--agent]`                                            | 기존 QA 테스트 유지, 새 e2e               |

### QaAgentWorkshop

- 입력과 전제 — CLI가 `agentRunSchema`, `agentVisitSchema`로 검증한다. 주소에 사용자 정보가 있거나 격리하지 않은 다른 컴퓨터면 브라우저를 열기 전에 거부한다.
- 정상 결과와 값의 부재 — 등록하지 못하면 `registered: null`과 `problems`를 반환한다. 등록본이 없는 실행은 `QA agent missing`으로 거부한다.
- 상태 소유자와 불변식 — `current.json`은 AgentStore만 한 번의 rename으로 바꾼다. 봉인한 버전의 이름은 내용의 다이제스트이며 실행 전에 다시 계산한다. 무엇을 등록할 수 있는지는 `packages/domain/quality`가 정한다.

| 실패 조건                    | 호출자가 받는 결과                   | 실패 후 남는 상태                               | 처리 주체와 복구 방법                         |
| ---------------------------- | ------------------------------------ | ----------------------------------------------- | --------------------------------------------- |
| 근거·예시·결함 확인 실패     | `problems`                           | 등록본 유지, draft 유지                         | 작성자가 고쳐 다시 validate                   |
| 앱이 명세와 다름             | `problems` 또는 `disputed`           | 등록본 유지                                     | 검사를 고치거나 `defects`에 이유를 적는다     |
| 검사 프로세스 종료·시간 초과 | 해당 검사 `blocked`                  | 다른 검사는 계속                                | 보고서의 이유를 확인                          |
| 격리 환경을 만들 수 없음     | `sandbox-unavailable` 오류           | 생성된 코드를 실행하지 않음                     | Linux면 Bubblewrap과 네임스페이스 설정을 확인 |
| 등록본 훼손                  | `QA agent files changed` 오류        | 그대로                                          | validate로 다시 등록                          |
| AI가 세 번 안에 못 끝냄      | `registered: null`과 이유            | 등록본 유지, 그 기능의 draft는 작성 전으로 복구 | 다시 실행하면 끝낸 기능은 건너뛴다            |
| 전용 폴더에 심볼릭 링크      | `Agent folder linked elsewhere` 오류 | 아무것도 쓰지 않음                              | 링크를 지우거나 위치를 바꾼다                 |
| AI 응답 실패                 | 공급자 오류 코드                     | 등록본 유지                                     | 공급자를 확인하거나 코딩 에이전트로 직접 작성 |
| 중단·시간 제한               | 남은 검사 `skipped`                  | 끝난 재입증은 저장                              | 다시 실행                                     |

## GoF 디자인 패턴 결정

- 인수 조건과 설계 문제 — 09·14·16은 생성 코드가 브라우저를 직접 만지지 않으면서 앱을 써야 한다. 19는 작성자가 사람 옆의 코딩 에이전트이거나 두 공급자 중 하나다.
- 후보와 결정
    - Proxy 채택. `Hands`가 `InspectingBrowserPort` 앞에서 허용한 요청만 전달하고 관찰한 양을 센다. 격리 프로세스에는 이 요청의 JSON만 오간다.
    - Strategy 재사용. `QaAuthorPort`는 기존 `ModelCli` 하위 클래스로 구현하고 `advisorOf`와 같은 방식으로 고른다. 직접 작성하는 흐름은 같은 draft 형식을 쓰므로 별도 전략이 필요 없다.
    - Template Method 미적용. 검사마다 순서가 같아 `Prover` 하나로 충분하다. 달라지는 것은 모듈의 `observe`와 `judge`뿐이다.
    - Memento 미적용. 이전 버전 폴더가 바뀌지 않으므로 상태를 따로 보관할 필요가 없다.
    - 격리 방법의 Strategy 미적용. 운영체제마다 다른 것은 실행 인자뿐이라 `confined`가 `Launch` 값을 골라 반환한다. 프로세스를 띄우고 끝내는 방법은 같다.
- 역할과 협력 — `Prover` → `CheckHostPort.observe` → 격리 프로세스 → `Hands`(Proxy) → `QaBrowser`. 끝나면 `CheckHostPort.judge`가 새 프로세스에서 판정한다.
- 검증 시나리오 — 브라우저와 격리 포트를 대역으로 바꿔도 등록·판정 규칙이 같다. 실제 어댑터는 각 패키지에서 확인하고 전체 흐름은 24의 e2e로 확인한다.

- 전용 폴더의 읽기와 쓰기는 `Enclosure` 하나를 거친다. 홈부터 대상까지 모든 단계에 링크가 있는지 확인한 뒤 접근한다. 생성된 코드는 파일을 쓸 수 없으므로 확인과 쓰기 사이에 링크를 바꿔 넣을 주체는 같은 사용자의 다른 프로그램뿐이며, 그 경우는 막지 않는다.

## 의존 관계와 영향 범위

- 의존 방향과 이유 — cli → bootstrap → qa-agent → ports ← qa-agent-files, qa-sandbox, qa-browser, source-analyzer, model-cli. 규칙은 quality(domain)에 둔다.
- 저장 위치 — 0.7.0부터 기본 위치와 원본 복원은 [프로젝트별 버전 고정 설계](project-runtime.md)를 따른다.
- 호환성 — `QaBrowserPort.open`에 선택 인자를 더한 하위 인터페이스를 쓰므로 기존 QA 호출은 그대로다. 기존 `RunQa`, `CheckQa`, `docs/qa/` 형식은 바꾸지 않는다. `--agent`를 붙일 때만 전용 경로로 간다.
- 실행 기록 — 전용 폴더의 `runs/`에 둔다. `--data-dir`을 프로젝트 밖으로 명시하면 같은 보고서를 `<data-dir>/qa/<실행 ID>/`에도 쓴다. 기존 실행 도구가 그 위치를 읽기 때문이다. 프로젝트 안이면 쓰지 않는다.
- 병렬 개발 — 한 명이 구현한다.

## 격리

Node 권한 모델(`--permission`)과 운영체제의 격리를 함께 쓴다. 둘 중 하나만 있어도 파일 접근이 막히고, 네트워크는 운영체제가 막는다. 환경 변수는 비우고, 내장 모듈과 패키지 import를 모듈 로더에서 거부하며, 문자열 실행을 V8 옵션으로 끈다. 두 운영체제 모두 셸을 거치지 않고 격리 프로그램을 절대 경로로 직접 실행한다.

| 막는 것        | macOS `/usr/bin/sandbox-exec`               | Linux `/usr/bin/bwrap`                                                                  |
| -------------- | ------------------------------------------- | --------------------------------------------------------------------------------------- |
| 네트워크       | `deny network*`                             | 새 네트워크 네임스페이스. 이 컴퓨터의 `127.0.0.1`에도 닿지 않는다                       |
| 외부 파일 읽기 | 봉인한 폴더, Node, 시스템 라이브러리만 허용 | 봉인한 폴더, Node 실행 파일, 시스템 라이브러리만 읽기 전용으로 연결한다                 |
| 파일 쓰기      | `/dev/null`만 허용                          | 루트까지 읽기 전용이다. `/dev/null`만 쓸 수 있다                                        |
| 프로세스       | `deny process-fork`, Node 외의 실행 거부    | 새 PID 네임스페이스. seccomp 필터가 새 프로세스와 네임스페이스를 거부하고 스레드만 허용 |
| 권한과 남은 일 | 부모가 `SIGKILL`로 끝낸다                   | capability를 모두 버린다. bwrap이나 ADE가 끝나면 안의 프로세스도 끝난다                 |

- Linux의 seccomp 필터는 프로그램이 직접 만들어 네 번째 파일 디스크립터로 bwrap에 넘긴다. 시스템 호출 번호가 CPU마다 달라 x64와 arm64만 지원한다. 다른 실행 형식(x32, 32비트)의 호출은 거부한다.
- bwrap의 `-try` 네임스페이스 옵션은 실패해도 계속하므로 쓰지 않는다. 배포판마다 다른 라이브러리 경로에만 `--ro-bind-try`를 쓴다. 라이브러리가 빠지면 Node가 시작하지 못하므로 격리는 약해지지 않는다.
- bwrap 파일이 있어도 커널, AppArmor, 컨테이너 설정이 네임스페이스를 막을 수 있다. Linux의 `ready()`는 임시 폴더의 빈 검사를 같은 방법으로 실행해 답을 받은 뒤에만 통과한다. 격리 없이 실행하는 경로는 두지 않는다.
- 시험을 실행할지는 제품 코드와 별개인 `packages/adapters/qa-sandbox/testing/host.ts`가 bwrap에 직접 물어 정한다. 네임스페이스를 만들 수 있으면 격리 시험을, 막혔으면 거절 시험을 실행하므로 제품의 오류가 시험을 건너뛰게 하지 않는다. 거절 시험은 모든 컴퓨터에서 실행한다. Linux에서는 시험할 명령에만 보이는 마운트로 `/usr/bin/bwrap` 자리에 `/usr/bin/false`를 두고, 시험 폴더와 빈 `/tmp` 외에는 읽기 전용으로 연결한다. 호스트의 설정과 파일은 바꾸지 않는다. macOS에서는 bwrap이 없는 Linux로 대신한다.
- Linux의 Node는 공식 배포본이나 시스템 라이브러리 폴더만 쓰는 배포판 패키지여야 한다. 라이브러리를 다른 폴더에 둔 Node는 시작하지 못하고 `sandbox-unavailable`이 된다.

## 구현 진입 전 검증 기록

| 검증 항목                  | 근거                                                                                         |
| -------------------------- | -------------------------------------------------------------------------------------------- |
| 인수 조건과 검증 방법      | 25개 조건을 위 표에 연결했다                                                                 |
| GoF 패턴 결정              | Proxy와 기존 Strategy의 역할을 실제 심벌에 연결했다                                          |
| 상태 소유권과 불변식       | 등록은 rename 한 번이고 이전 버전을 지우지 않는다                                            |
| 입력·결과·실패 처리        | 위 실패 표와 `CheckAnswer`, `ValidationReceipt`                                              |
| 의존 방향과 외부 작업 대체 | `pnpm check:deps`와 포트 대역                                                                |
| 호출자 영향과 작업 경계    | `createQaAgent`, `addQaCommands`, `QaVisit` 사용처를 확인했다                                |
| 계약 선언 검사             | `packages/contracts/qa-agent.ts`, `packages/application/ports/qa-agent.ts`를 `tsc -b`로 확인 |

- 미결정 사항과 해결 방법 — 명세의 ‘결정되지 않은 것’에 고른 값을 적었다.
