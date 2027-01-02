---
id: AI-ASK
title: 정해진 형식의 답을 AI에 요청하기
status: ready
roles: [developer]
code:
    [
        packages/contracts/structured.ts,
        packages/application/ports/structured.ts,
        packages/adapters/model-cli/structured.ts,
        packages/adapters/claude-cli/index.ts,
        packages/adapters/codex-cli/index.ts,
        packages/bootstrap/structured.ts,
        packages/sdk/index.ts,
        scripts/pack.ts,
    ]
---

# 정해진 형식의 답을 AI에 요청하기

## 목적

다른 프로젝트의 개발자가 ADE의 내부 파일을 불러오지 않고 배포 패키지의 `askStructured`로 AI에 묻는다. 답은 개발자가 준 스키마에 맞을 때만 받는다. 첫 사용자는 Academy-AX의 `scripts/code-map/explain.py`다.

## 범위 밖

- 환경 변수 `ADE_AI_PROVIDER`는 읽지 않는다. 호출한 코드에 적힌 값만으로 어느 회사에 보낼지 알 수 있어야 한다.
- 실패한 요청을 다시 보내거나 다른 공급자로 보내지 않는다.
- 선택 항목, 배열, 숫자, 참조와 `description`을 지원하지 않는다. 검사하지 못하는 스키마를 받아들이면 답이 검증됐다고 오해할 수 있다.
- 모델 이름을 고르는 옵션은 없다. 기존 ADE 요청과 같은 모델을 쓴다.
- 입력 문장을 고치거나 안내를 덧붙이지 않는다. 입력에 든 외부 데이터를 믿지 말라는 지시는 호출자가 적는다.

## 선행 조건

- 격리와 로그인 조건은 [AI-PROVIDER](ai-provider.md)와 같다. Claude 토큰 파일은 호출한 프로세스의 작업 폴더에서 찾는다.

## 인수 조건

### AI-ASK-01 명시한 공급자에만 묻는다

- 검증: unit
- 위험: 높음
- 전제: 환경 변수 `ADE_AI_PROVIDER`가 `codex`다.
- 조작: `askStructured`의 `provider`를 아래와 같이 넘긴다.
- 기대: 선택한 공급자가 실패하면 그 오류로 끝나고 다른 공급자를 부르지 않는다.

| provider   | 기대                                                           |
| ---------- | -------------------------------------------------------------- |
| 생략       | Claude에 묻는다                                                |
| `'claude'` | Claude에 묻는다                                                |
| `'codex'`  | Codex에 묻는다                                                 |
| `'gemini'` | `INVALID_STRUCTURED_REQUEST` 오류. 어느 공급자도 부르지 않는다 |
| `null`     | `INVALID_STRUCTURED_REQUEST` 오류. 어느 공급자도 부르지 않는다 |

### AI-ASK-02 스키마에 맞는 답만 돌려준다

- 검증: unit
- 위험: 높음
- 전제: 스키마는 키 `0`에 객체를 요구하고, 그 객체는 문자열 `title`과 `core`, `knowledge` 중 하나인 `group`을 요구한다.
- 조작: 공급자가 아래와 같이 답한다.

| 답                                                      | 기대                             |
| ------------------------------------------------------- | -------------------------------- |
| `{"0":{"title":"자료 저장","group":"core"}}`            | 받은 객체를 그대로 돌려준다      |
| `{"0":{"title":"자료 저장"}}`                           | `CLAUDE_MALFORMED_RESPONSE` 오류 |
| `{"0":{"title":"자료 저장","group":"core","more":"x"}}` | `CLAUDE_MALFORMED_RESPONSE` 오류 |
| `{"0":{"title":"자료 저장","group":"special"}}`         | `CLAUDE_MALFORMED_RESPONSE` 오류 |
| `{"0":{"title":1,"group":"core"}}`                      | `CLAUDE_MALFORMED_RESPONSE` 오류 |
| `{"0":["자료 저장","core"]}`                            | `CLAUDE_MALFORMED_RESPONSE` 오류 |
| `{}`                                                    | `CLAUDE_MALFORMED_RESPONSE` 오류 |
| `null`                                                  | `CLAUDE_MALFORMED_RESPONSE` 오류 |

### AI-ASK-03 검사할 수 없는 스키마는 보내지 않는다

- 검증: unit
- 위험: 높음
- 조작: 아래 스키마로 요청한다.

| 스키마                                                           | 기대                                                     |
| ---------------------------------------------------------------- | -------------------------------------------------------- |
| 문자열과 `enum`이 든 객체를 두 단계로 중첩                       | 공급자에 같은 스키마를 보낸다                            |
| 최상위가 문자열                                                  | `UNSUPPORTED_ANSWER_SCHEMA` 오류. 공급자를 부르지 않는다 |
| `additionalProperties`가 없거나 `true`                           | `UNSUPPORTED_ANSWER_SCHEMA` 오류. 공급자를 부르지 않는다 |
| `required`가 없거나 `properties`의 이름과 다름                   | `UNSUPPORTED_ANSWER_SCHEMA` 오류. 공급자를 부르지 않는다 |
| 안쪽 객체만 위 규칙을 어김                                       | `UNSUPPORTED_ANSWER_SCHEMA` 오류. 공급자를 부르지 않는다 |
| `number`, `array`, `["string","null"]` 타입                      | `UNSUPPORTED_ANSWER_SCHEMA` 오류. 공급자를 부르지 않는다 |
| `enum`이 비었거나, 겹치거나, 문자열이 아닌 값이 있음             | `UNSUPPORTED_ANSWER_SCHEMA` 오류. 공급자를 부르지 않는다 |
| `minLength`, `$ref`, `anyOf`, `description`처럼 표에 없는 키워드 | `UNSUPPORTED_ANSWER_SCHEMA` 오류. 공급자를 부르지 않는다 |
| 자기 자신을 가리켜 JSON으로 쓸 수 없음                           | `UNSUPPORTED_ANSWER_SCHEMA` 오류. 공급자를 부르지 않는다 |

### AI-ASK-04 옵션의 기본값을 채우고 잘못된 옵션은 거부한다

- 검증: unit
- 조작: 아래 옵션으로 요청한다.

| 옵션                                    | 기대                                                      |
| --------------------------------------- | --------------------------------------------------------- |
| `effort`와 `timeoutMs`를 생략           | `low`와 120,000밀리초로 묻는다                            |
| `effort: 'medium'`, `timeoutMs: 180000` | 넘긴 값으로 묻는다                                        |
| `input`이 없거나 공백뿐                 | `INVALID_STRUCTURED_REQUEST` 오류. 공급자를 부르지 않는다 |
| `schema`가 없거나 배열                  | `INVALID_STRUCTURED_REQUEST` 오류. 공급자를 부르지 않는다 |
| `effort: 'high'`                        | `INVALID_STRUCTURED_REQUEST` 오류. 공급자를 부르지 않는다 |
| `timeoutMs`가 0, 1.5, 900001            | `INVALID_STRUCTURED_REQUEST` 오류. 공급자를 부르지 않는다 |
| `signal`이 `AbortSignal`이 아님         | `INVALID_STRUCTURED_REQUEST` 오류. 공급자를 부르지 않는다 |
| `timeout`처럼 없는 옵션                 | `INVALID_STRUCTURED_REQUEST` 오류. 공급자를 부르지 않는다 |

### AI-ASK-05 입력과 스키마는 각각 64KiB까지 보낸다

- 검증: unit
- 위험: 높음
- 조작: UTF-8 크기가 아래와 같은 입력이나 스키마로 요청한다.
- 기대: 답이 64KiB를 넘으면 기존 규칙대로 `<공급자>_MALFORMED_RESPONSE` 오류다.

| 대상   | 크기         | 기대                                                 |
| ------ | ------------ | ---------------------------------------------------- |
| 입력   | 65,536바이트 | 공급자에 보낸다                                      |
| 입력   | 65,537바이트 | `MODEL_INPUT_TOO_LARGE` 오류. 공급자를 부르지 않는다 |
| 스키마 | 65,536바이트 | 공급자에 보낸다                                      |
| 스키마 | 65,537바이트 | `MODEL_INPUT_TOO_LARGE` 오류. 공급자를 부르지 않는다 |

### AI-ASK-06 실패는 내용 없는 코드로 알린다

- 검증: unit
- 위험: 높음
- 조작: Claude에 묻는 동안 아래 일이 생긴다.
- 기대: 오류의 메시지는 코드와 같고 입력, 답, CLI의 출력이 들어 있지 않다.

| 일어난 일                     | 기대                         |
| ----------------------------- | ---------------------------- |
| 부르기 전에 이미 취소함       | `CLAUDE_CANCELLED` 오류      |
| 답을 기다리는 동안 취소함     | `CLAUDE_CANCELLED` 오류      |
| `timeoutMs`가 지남            | `CLAUDE_TIMEOUT` 오류        |
| CLI가 비밀 값을 출력하고 끝남 | `CLAUDE_UNAVAILABLE` 오류    |
| Claude 토큰이 없음            | `CLAUDE_TOKEN_REQUIRED` 오류 |

### AI-ASK-07 기존 격리를 거쳐 입력을 전달한다

- 검증: unit
- 위험: 높음
- 조작: Claude와 Codex를 대신하는 프로그램에 `effort: 'medium'`으로 묻는다.
- 기대: 두 공급자 모두 기존 격리 함수로 프로그램을 시작한다.
- 기대: 입력은 표준 입력으로만 전달하고 실행 인자에 적지 않는다.
- 기대: 넘긴 스키마와 `medium`이 CLI에 전달된다.

### AI-ASK-08 배포 패키지의 루트에서 함수와 타입을 가져온다

- 검증: e2e
- 위험: 높음
- 전제: 별도 프로젝트에 배포 파일을 풀었고 로그인 정보가 없다.
- 조작: `auto-develop-everything`에서 `askStructured`와 `StructuredRequest`를 가져온다.
- 기대: 이미 취소한 신호로 부르면 기본 공급자는 `CLAUDE_CANCELLED`, `provider: 'codex'`는 `CODEX_CANCELLED` 오류다.
- 기대: 지원하지 않는 스키마는 `UNSUPPORTED_ANSWER_SCHEMA` 오류다.
- 기대: TypeScript에서 결과의 타입은 `Record<string, unknown>`이고 `provider: 'gemini'`는 컴파일 오류다.

## 결정되지 않은 것

- `timeoutMs`의 기본값은 기존 짧은 요청(기능 지도 요약)과 같은 120초, 상한은 기존에 가장 긴 요청(검사 작성)과 같은 900초로 정했다.
- 속성이 하나도 없는 객체 스키마는 받아들인다. 답은 `{}`만 통과한다.
