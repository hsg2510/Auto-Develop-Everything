# AI 공급자의 Linux 격리 설계

- 관련 명세 [AI-PROVIDER](../specs/ai-provider.md)
- 설계 수준과 선택 이유 — 변경. 격리 방법이 하나 늘고, 준비 확인에 새 오류가 생긴다.
- 구현 진입 판정 — **진입 가능**

## 인수 조건과 호출 계약

| 인수 조건 ID | 호출자 → 책임 모듈                            | 공개 진입점과 타입 선언 위치                                                | 검증 방법                                     |
| ------------ | --------------------------------------------- | --------------------------------------------------------------------------- | --------------------------------------------- |
| 10, 17       | claude-cli, codex-cli → model-cli             | `confine`, `inFolder`, `packages/adapters/model-cli/sandbox.ts`             | 규칙은 모든 OS, 실제 차단은 macOS와 Linux에서 |
| 14, 18       | `ModelCli`(`ClaudeCli`, `CodexCli`) → sandbox | `confinable`, `ensureConfinement`, `packages/adapters/model-cli/sandbox.ts` | bwrap이 없거나 실패하는 상황                  |
| 19           | claude-cli, codex-cli → model-cli             | `installed`, `platformFile`, `packages/adapters/model-cli/installed.ts`     | 설치 형태를 흉내 낸 임시 폴더                 |
| 20           | `CodexCli` → stream                           | `finalAnswer`, `packages/adapters/codex-cli/stream.ts`                      | 이벤트 문자열                                 |

### 준비 확인과 호출

- 입력과 전제 — `ready()`와 호출마다 격리를 먼저, 로그인을 그다음 확인한다. 순서는 `ModelCli`가 정하고 공급자는 로그인만 확인한다. 격리할 수 없는 컴퓨터에서 로그인부터 요구하지 않기 위해서다.
- 정상 결과와 값의 부재 — `ensureConfinement()`는 AI를 부르는 것과 같은 규칙으로 `true`를 실행해 본다. 파일이 있는지만 보면 사용자 네임스페이스가 막힌 컴퓨터를 구분할 수 없다. 확인은 5초와 호출의 신호 중 먼저 온 것에서 끝나고, 호출이 취소됐으면 격리 실패로 보고하지 않는다.
- 상태 소유자와 불변식 — `inFolder`가 임시 폴더를 만들고 지운다. 격리하지 않은 `Launch`는 만들지 않는다.

| 실패 조건                       | 호출자가 받는 결과                              | 실패 후 남는 상태       | 처리 주체와 복구 방법                                |
| ------------------------------- | ----------------------------------------------- | ----------------------- | ---------------------------------------------------- |
| Linux에서 bwrap이 없거나 실패함 | `SetupRequired('MODEL_SANDBOX_UNAVAILABLE')`    | 실행을 만들지 않음      | 사용자가 bubblewrap과 사용자 네임스페이스를 준비한다 |
| 로그인이 없음                   | `LoginRequired`. `SetupRequired`의 하위 타입    | 실행을 만들지 않음      | 사용자가 로그인한다                                  |
| macOS와 Linux가 아님            | `ready()`는 통과, 호출은 `<공급자>_UNAVAILABLE` | AI 없이 탐색을 계속한다 | 지금과 같다                                          |
| CLI가 없거나 실행 파일이 아님   | `<공급자>_UNAVAILABLE`                          | 임시 폴더를 지움        | 사용자가 CLI 설치를 확인한다                         |

`MODEL_SANDBOX_UNAVAILABLE`은 공급자와 무관하다. 문구는 CLI의 `messages.ts`와 서버의 `problem.ts`(409)가 정한다.

## GoF 디자인 패턴 결정

- 인수 조건과 설계 문제 — 운영체제마다 격리 프로그램과 규칙이 다르다.
- 후보와 결정 — Template Method인 `ModelCli`를 재사용한다. 격리 방법은 Strategy 후보지만 미적용한다. 구현이 둘이고 실행 중에 바뀌지 않으며, 이미 `Launch`라는 값 하나로 결과가 같다. `confine` 안의 분기 하나면 공급자 코드는 운영체제를 모른다.
- 역할과 협력 — `ModelCli.ask` → `ensureConfinement` → `run`(로그인 확인) → `isolated` → `inFolder` → `confine` → `execute`.
- 검증 시나리오 — 같은 시험(허용된 파일 읽기, 저장소 읽기, 홈에 쓰기, 다른 프로그램 실행)을 두 운영체제에서 그대로 통과한다.

## Linux 격리 규칙

- 빈 파일 시스템에서 시작해 필요한 파일만 하나씩 붙인다. `/usr`나 `/etc`를 통째로 붙이면 셸, 전역 npm 패키지, 계정 목록이 함께 보인다.
- C 라이브러리는 배포판별 위치에서 이름으로 찾는다. Claude는 glibc나 musl에 연결돼 있고 Codex는 정적으로 연결돼 있다. `ldd`는 대상 파일을 실행할 수 있어 쓰지 않는다.
- `/tmp`를 고정해 쓴다. `TMPDIR`은 저장소나 다른 사용자가 쓰는 폴더를 가리킬 수 있다.
- 프로세스, IPC, 사용자 네임스페이스를 나누고 네트워크만 공유한다. 권한을 모두 버리고, ADE가 끝나면 함께 끝낸다.
- 쓸 수 있는 곳은 임시 폴더뿐이고 여기서는 프로그램을 실행할 수 없다. Ubuntu 22.04의 bwrap 0.6.1에는 noexec 옵션이 없지만 원본 마운트의 noexec는 유지한다. 그래서 bwrap을 두 번 쓴다. 바깥쪽은 임시 폴더를 noexec로 다시 마운트하고, CLI는 안쪽에서 실행한다. 바깥쪽도 빈 파일 시스템에서 시작한다. 시스템의 `sh`, `mount`, `bwrap`과 그 라이브러리, 안쪽에 넘길 파일만 읽기 전용으로 보이며 권한은 새 네임스페이스 안에서만 통하는 두 개다. 안쪽은 권한을 모두 버린다.
    - `CAP_SYS_ADMIN` — 임시 폴더를 noexec로 다시 마운트한다.
    - `CAP_SETFCAP` — 안쪽 bwrap이 바깥쪽의 사용자 0을 새 네임스페이스에 매핑한다. Linux 5.12부터 필요하다(user_namespaces(7)). Ubuntu 22.04, bwrap 0.6.1에서 이 권한이 없으면 `setting up uid map: Operation not permitted`로 실패했고, `CAP_SETUID`와 `CAP_SETGID`로는 대신할 수 없었다.
- 프로세스 네임스페이스는 바깥쪽에서 한 번만 나누고 `/proc`을 안쪽에 물려준다. root로 실행하면 bwrap이 `/proc` 일부를 가려 안쪽에서 새로 마운트할 수 없기 때문이다. CLI에는 준비용 bwrap의 프로세스만 더 보인다.
- noexec를 피하는 `memfd_create`, `mount`, `fsopen`은 seccomp로 막는다. `--dev`는 쓸 수 있는 `/dev/shm`을 만들므로 장치 파일을 하나씩 붙인다. 필터는 x64와 arm64만 지원하며 다른 프로세서에서는 AI를 실행하지 않는다.
- 남는 한계 — 네트워크를 공유하므로 로컬 포트와 추상 유닉스 소켓에는 연결할 수 있다.

## 의존 관계와 영향 범위

- 의존 방향과 이유 — claude-cli, codex-cli → model-cli. 새 의존은 없다.
- 호환성 — macOS의 seatbelt 규칙과 호출 인자는 그대로다. Linux는 AI 없이 계속하던 동작에서 macOS처럼 격리와 로그인을 먼저 확인하는 동작으로 바뀐다. `--no-ai`는 영향을 받지 않는다.
- 병렬 개발 — `packages/adapters/{model-cli,claude-cli,codex-cli}`, `tests/provider.test.ts`와 이 명세·설계만 고친다. 사용자 문구와 전용 QA의 격리(`qa-sandbox`)는 다른 담당이다.

## 구현 진입 전 검증 기록

| 검증 항목                  | 근거                                                                                            |
| -------------------------- | ----------------------------------------------------------------------------------------------- |
| 인수 조건과 검증 방법      | 10, 14, 17–20을 단위 테스트에 연결했다. 실제 로그인을 쓰는 모델 호출은 자동으로 확인하지 않는다 |
| GoF 패턴 결정              | Template Method 재사용, Strategy 미적용 이유를 적었다                                           |
| 상태 소유권과 불변식       | 임시 폴더만 상태이며 `inFolder`가 성공과 실패 모두에서 지운다                                   |
| 입력·결과·실패 처리        | 격리 실패와 로그인 실패는 시작 전에, CLI 실패는 호출에서 구분한다                               |
| 의존 방향과 외부 작업 대체 | 격리 프로그램의 경로를 바꿔 실패를 시험한다                                                     |
| 호출자 영향과 작업 경계    | `ready()`의 호출자는 오류를 그대로 전달하므로 application과 bootstrap은 바꾸지 않는다           |
| 계약 선언 검사             | 세 패키지를 `tsc -b`로 확인한다                                                                 |
