# 브라우저 자율 탐색의 인터페이스 설계

- 명세: [BROWSER-QA](../specs/browser-qa.md)
- 수준: 전체 설계
- 진입 판정: 진입 가능

## 책임과 의존 방향

새 패키지를 만들지 않고 기존 패키지 안에 독립된 모듈을 둔다. 의존 방향은 바뀌지 않는다.

| 모듈                                                         | 책임                                                            | 조건          |
| ------------------------------------------------------------ | --------------------------------------------------------------- | ------------- |
| `packages/contracts/browser-qa.ts`                           | 프로젝트 코드의 선언, 상태, 행동, 보고서의 형식                 | 08, 10        |
| `packages/domain/quality/controls.ts`                        | 접근성 구조에서 컨트롤을 읽고 후보를 제안                       | 01            |
| `packages/domain/quality/exploration-map.ts`                 | 시도한 행동과 화면 사이의 길을 소유하고 다음 행동을 결정        | 02, 03, 09    |
| `packages/domain/quality/exploration-scope.ts`               | 행동과 화면이 허용 범위 안인지 판단                             | 13            |
| `packages/domain/quality/exploration-result.ts`              | 브라우저가 알린 오류의 위반 판정과 실행의 최종 판정             | 04, 06, 07    |
| `packages/application/qa/explore/`                           | 방문, 탐색, 재현의 순서                                         | 04–07, 11, 13 |
| `packages/adapters/qa-sandbox/explorer.ts`                   | 프로젝트 함수를 호출마다 별도 프로세스에서 실행하고 응답을 검증 | 08            |
| `packages/adapters/qa-files/browser-qa.ts`                   | 코드의 사본, 이력, 캡처, 보고서                                 | 09            |
| `packages/bootstrap/browser-qa.ts`, `apps/cli/browser-qa.ts` | 조립, 옵션, 종료코드                                            | 10, 12        |

`InspectingBrowserPort`는 바꾸지 않고 그대로 쓴다. 이 컴퓨터와 `--isolated`의 경계는 `admit`, 사설 주소의 차단은 `NetworkTargetGuard`를 재사용한다. 등록된 전용 검사의 카드와 `CheckHostPort`는 사용하지 않는다.

## 계약

| 진입점               | 입력과 결과                                               | 실패할 때                                                                                      |
| -------------------- | --------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `addBrowserQa`       | `qa` 명령을 받아 `explore <url>`을 등록                   | 프로그램에 속하지 않은 명령이면 바로 예외                                                      |
| `ExploreApp.execute` | `BrowserQaRequest` → 보고서와 파일 경로                   | 주소, 샌드박스, 코드의 선언이 잘못되면 브라우저를 열기 전에 거부. 그 뒤의 실패는 보고서에 남김 |
| `ExplorerHostPort`   | `describe`, `observe`, `actions`, `judge` → `CheckAnswer` | 프로젝트 코드의 실패는 예외가 아니라 `failed`                                                  |
| `BrowserQaFilesPort` | `seal`, `history`, `remember`, `capture`, `publish`       | 링크나 누락은 거부. 읽을 수 없는 이력은 빈 이력                                                |

## 상태와 불변식

- `ExplorationMap`만 시도 횟수와 화면 사이의 길을 바꾼다. 이력에는 이름의 해시만 내보낸다.
- `ExploreVisit`은 이미 깨진 불변조건을 기억해 다음 행동의 탓으로 돌리지 않는다. 화면마다 새 `ReadingHands`를 만들어 읽지 않은 관찰을 거부한다.
- 행동의 단계마다 화면의 경로를 확인한다. 범위를 벗어나면 남은 단계를 실행하지 않고 프로젝트 코드에도 그 화면을 보이지 않는다.
- 판정하지 못한 것이 하나라도 있으면 `passed`가 될 수 없다.
- 프로젝트 코드는 시작할 때 만든 임시 사본에서 실행하고, 끝나면 사본을 지운다.
- 중단된 실행도 보고서와 이력을 쓴다.

## 패턴

| 후보            | 결정 | 이유                                                                             |
| --------------- | ---- | -------------------------------------------------------------------------------- |
| Adapter         | 적용 | `SandboxedExplorer`가 프로세스 메시지를, `BrowserQaFiles`가 파일을 포트로 바꾼다 |
| Proxy           | 적용 | `ReadingHands`가 `InspectingBrowserPort` 앞에서 읽기만 허용한다                  |
| Strategy        | 보류 | 고르는 정책이 하나다. 상태와 결정이 `ExplorationMap`에 함께 있어야 이해하기 쉽다 |
| Template Method | 제외 | 프로젝트가 상속할 클래스를 주면 프로젝트 코드를 ADE의 프로세스에서 실행해야 한다 |

## 선택한 것

- **프로세스 분리**: 함수마다 프로세스를 새로 만든다. 단계마다 프로세스가 세 개 필요하지만 기존 검사와 같은 격리를 쓰고, 관찰한 값이 판정 코드의 전역 상태로 새지 않는다.
- **재현**: 전체 행동을 먼저 다시 하고, 재현되면 `shorten`으로 최대 8번 줄여 본다.
- **시간 제한**: 진행 중인 브라우저 조작은 끊지 않고 끝난 뒤 멈춘다. 마지막 행동을 판정하지 못했을 수 있어 `incomplete`로 둔다.
- **이력의 키**: 프로젝트의 실제 경로와 대상 호스트로 만든다. 로컬 앱의 포트는 실행마다 바뀌므로 뺀다. 이력은 순서에만 쓰이며 판정에 영향을 주지 않는다.

## 검증

조건마다 제목에 ID를 적은 테스트를 둔다.

- 정책: `packages/domain/quality/exploration.test.ts`
- 순서와 실패 처리: `packages/application/qa/explore.test.ts`
- 격리: `packages/adapters/qa-sandbox/explorer.test.ts`
- 파일: `packages/adapters/qa-files/browser-qa.test.ts`
- 실제 앱과 CLI: `tests/e2e/browser-qa.spec.ts`. 정상 앱 하나와 결함을 넣은 앱 셋을 사용한다.
