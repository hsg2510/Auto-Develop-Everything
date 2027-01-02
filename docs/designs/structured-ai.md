# 구조화된 AI 요청 인터페이스 설계

- 관련 명세 [AI-ASK](../specs/structured-ai.md)
- 설계 수준과 선택 이유 — 전체. 배포 패키지에 새 공개 함수가 생기고 여러 패키지가 계약을 함께 쓴다.
- 구현 진입 판정 — **진입 가능**

## 인수 조건과 호출 계약

| 인수 조건 ID | 호출자 → 책임 모듈                             | 공개 진입점과 타입 선언 위치                                                                                                    | 검증 방법                               |
| ------------ | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| 01, 04       | 소비자 → bootstrap                             | `askStructured`(`packages/bootstrap/structured.ts`), `StructuredRequest`(`packages/contracts/structured.ts`)                    | unit. 어댑터 패키지를 대역으로 바꾼다   |
| 02, 03, 05   | bootstrap → model-cli                          | `StructuredModelPort`(`packages/application/ports/structured.ts`), `CliStructured`(`packages/adapters/model-cli/structured.ts`) | unit. `ModelCli`의 대역이 답한다        |
| 06           | `CliStructured` → `ModelCli.ask`               | 기존 계약                                                                                                                       | unit. 실패하는 `ModelCli` 대역          |
| 07           | `ClaudeStructured`, `CodexStructured` → 각 CLI | 각 어댑터의 `index.ts`                                                                                                          | unit. CLI 대신 Node 프로그램을 실행한다 |
| 08           | 소비자 → 배포 패키지                           | `scripts/pack.ts`가 만드는 `index.js`, `index.d.ts`                                                                             | `tests/package/e2e`. 모델에 묻지 않는다 |

화면이 없어 일반·고급 E2E와 브라우저 QA 지원 코드는 해당하지 않는다. 08은 배포 파일을 별도 프로젝트에 풀어 확인한다.

### askStructured

- 입력과 전제 — 외부 입력이므로 `structuredRequestSchema`가 모르는 옵션까지 거부한다. 스키마의 내용은 답을 검사하는 `CliStructured`가 판정한다. 검사할 수 있는 범위와 받아들이는 범위가 한 파일에 있어야 어긋나지 않는다.
- 정상 결과와 값의 부재 — 스키마에 맞는 객체만 돌려준다. 부분 결과나 `undefined`는 없다.
- 상태 소유자와 불변식 — 상태가 없다. 스키마는 크기를 재면서 JSON으로 한 번 복사한다. 호출자가 기다리는 동안 원본을 바꿔도 보낸 스키마와 검사하는 스키마가 같다.

| 실패 조건                      | 호출자가 받는 결과                                                      | 실패 후 남는 상태   | 처리 주체와 복구 방법       |
| ------------------------------ | ----------------------------------------------------------------------- | ------------------- | --------------------------- |
| 옵션이 틀림                    | `INVALID_STRUCTURED_REQUEST`                                            | 어댑터를 읽지 않음  | 호출 코드를 고친다          |
| 지원하지 않는 스키마           | `UNSUPPORTED_ANSWER_SCHEMA`                                             | CLI를 시작하지 않음 | 호출 코드를 고친다          |
| 입력이나 스키마가 64KiB를 넘음 | `MODEL_INPUT_TOO_LARGE`                                                 | CLI를 시작하지 않음 | 호출자가 나눠 묻는다        |
| 격리나 로그인이 준비되지 않음  | 기존 `SetupRequired` 코드                                               | CLI를 시작하지 않음 | 사용자가 준비한다           |
| CLI 실패, 취소, 시간 초과, 답  | `<공급자>_UNAVAILABLE`, `_CANCELLED`, `_TIMEOUT`, `_MALFORMED_RESPONSE` | 임시 폴더를 지움    | 호출자가 다시 물을지 정한다 |

## GoF 디자인 패턴 결정

- 인수 조건과 설계 문제 — 01, 07. 공급자마다 실행 방법이 다르고 요청 계약은 같다.
- 후보와 결정 — `ModelCli`의 Template Method와 `CliSummary`처럼 포트를 구현하는 Adapter를 재사용한다. 스키마 노드는 문자열과 객체 둘뿐이라 Composite나 Interpreter 클래스는 만들지 않는다. 구분 가능한 유니온과 재귀 함수 하나로 충분하다.
- 역할과 협력 — `askStructured` → 공급자별 로더 → `CliStructured.ask` → `ModelCli.ask` → 격리된 CLI → `matches`. 실패는 코드만 가진 `Error`로 그대로 올라온다.
- 검증 시나리오 — 공급자를 바꿔도 같은 질문이 전달되고, 한쪽이 실패해도 다른 쪽을 읽지 않는다.

## 의존 관계와 영향 범위

- 의존 방향과 이유 — bootstrap → ports·contracts ← model-cli ← claude-cli·codex-cli. 새 패키지와 새 의존은 없어 `check-deps`, TypeScript 참조와 잠금 파일을 바꾸지 않는다.
- 호환성 — 기존 공개 함수와 포트는 그대로이고 내보내는 이름만 늘어난다. Academy-AX의 `ade.ts`는 내부 경로 대신 `askStructured({ input, schema, provider, timeoutMs: 180_000 })`를 쓸 수 있다. 그 저장소는 이번에 바꾸지 않는다.
- 품질 설정 — 새 파일은 모두 기존 패키지 안에 있어 현재 tsconfig, ESLint와 Vitest 대상에 들어간다.
- 병렬 개발 — onboard, 소비자 안내와 README, 코드 지도, 전체 빌드는 다른 담당이다.

## 구현 진입 전 검증 기록

| 검증 항목                  | 근거                                                                                      |
| -------------------------- | ----------------------------------------------------------------------------------------- |
| 인수 조건과 검증 방법      | 01–07은 단위 테스트, 08은 배포 파일 테스트에 연결했다                                     |
| GoF 패턴 결정              | Template Method와 Adapter 재사용, Composite 미적용 이유를 적었다                          |
| 상태 소유권과 불변식       | 상태가 없고 스키마는 복사본만 쓴다                                                        |
| 입력·결과·실패 처리        | 실패 표의 코드를 01, 03–06이 확인한다                                                     |
| 의존 방향과 외부 작업 대체 | CLI는 `ModelCli` 대역이나 무해한 프로그램으로 바꾼다                                      |
| 품질 설정의 영향           | 새 경로가 없다                                                                            |
| 호출자 영향과 작업 경계    | 기존 호출자는 바뀌지 않는다. 담당 밖 파일은 고치지 않는다                                 |
| 계약 선언 검사             | 소스 경로로 연결한 임시 tsconfig로 emit 없이 타입을 검사한다. 프로젝트 빌드는 부모가 한다 |

- 미결정 사항과 해결 방법 — 없음
