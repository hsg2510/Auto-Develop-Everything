---
id: AI-PROVIDER
title: AI 분석에 쓸 Claude와 Codex 고르기
status: ready
roles: [developer]
code:
    [
        packages/adapters/model-cli,
        packages/adapters/claude-cli,
        packages/adapters/codex-cli,
        packages/bootstrap,
        apps/cli/index.ts,
        apps/cli/qa.ts,
        apps/cli/messages.ts,
        apps/server/problem.ts,
    ]
---

# AI 분석에 쓸 Claude와 Codex 고르기

## 목적

개발자가 이미 구독하는 Claude나 Codex로 `ade explore`와 `ade qa run --ai`의 AI 분석을 실행한다. 로그인이 필요하면 실행하기 전에 무엇을 해야 하는지 알 수 있다.

## 범위 밖

- 로그인 창을 자동으로 열지 않는다. 실행할 명령만 알려 준다.
- Codex의 토큰은 `.env.local`과 `.env`에서 읽지 않는다. Codex의 로그인은 `codex login`이 관리한다.
- `ANTHROPIC_API_KEY`는 쓰지 않는다. 구독과 별도로 요금이 나온다.
- 토큰을 서버에 보내 유효한지 미리 확인하지 않는다. 형식이 맞지만 만료된 Claude 토큰이면 지금처럼 AI 없이 탐색을 계속한다.
- 시작한 실행의 AI를 재개할 때 바꾸지 않는다. 화면 정보를 받을 회사를 실행을 시작한 사람이 정했기 때문이다.
- 토큰 파일은 ADE를 실행한 폴더에서만 찾는다. `--project`로 지정한 폴더에서는 찾지 않는다.
- 자동 테스트는 실제 로그인으로 모델에 묻지 않는다. Linux의 격리는 시스템 프로그램을 대신 실행해 확인한다.

## 인수 조건

### AI-PROVIDER-01 고르지 않으면 Claude에 묻는다

- 검증: unit
- 위험: 높음
- 조작: `ade explore`, `ade qa run`, `ade serve`를 아래 옵션으로 실행한다.

| 옵션                | 기대                                 |
| ------------------- | ------------------------------------ |
| 없음                | Claude에 묻는다                      |
| `--provider claude` | Claude에 묻는다                      |
| `--provider codex`  | Codex에 묻는다                       |
| `--provider gemini` | 종료 코드 1로 실행을 시작하지 않는다 |

### AI-PROVIDER-02 Claude 토큰을 정해진 순서로 찾는다

- 검증: unit
- 위험: 높음
- 전제: `CLAUDE_CODE_OAUTH_TOKEN`을 아래 위치에 서로 다른 값으로 적는다. 빈 값은 없는 것으로 본다.

| 셸 환경 변수 | `.env.local` | `.env` | 기대                         |
| ------------ | ------------ | ------ | ---------------------------- |
| 있음         | -            | -      | 셸 환경 변수의 값을 쓴다     |
| 없음         | 있음         | -      | `.env.local`의 값을 쓴다     |
| 없음         | 없음         | 있음   | `.env`의 값을 쓴다           |
| 없음         | 없음         | 없음   | `CLAUDE_TOKEN_REQUIRED` 오류 |

### AI-PROVIDER-03 커밋될 수 있는 파일의 토큰은 쓰지 않는다

- 검증: unit
- 위험: 높음
- 조작: `.env.local`에만 토큰이 있는 폴더에서 토큰을 찾는다.

| 폴더의 상태                                       | 기대                        |
| ------------------------------------------------- | --------------------------- |
| Git 저장소이고 `.gitignore`에 파일이 있음         | 토큰을 쓴다                 |
| Git 저장소이고 `.gitignore`에 파일이 없음         | `CLAUDE_TOKEN_EXPOSED` 오류 |
| `.gitignore`에 있지만 이미 커밋한 파일            | `CLAUDE_TOKEN_EXPOSED` 오류 |
| `.gitignore`에 있지만 커밋한 파일을 가리키는 링크 | `CLAUDE_TOKEN_EXPOSED` 오류 |
| Git 저장소이지만 Git이 읽지 못함                  | `CLAUDE_TOKEN_EXPOSED` 오류 |
| Git 저장소가 아님                                 | 토큰을 쓴다                 |

### AI-PROVIDER-04 Codex 로그인이 없거나 만료가 가까우면 시작하지 않는다

- 검증: unit
- 위험: 높음
- 전제: `CODEX_HOME`의 `auth.json`이 아래와 같다.
- 조작: Codex로 AI 분석을 시작한다.

| 로그인 정보                              | 기대                        |
| ---------------------------------------- | --------------------------- |
| 파일이 없음                              | `CODEX_LOGIN_REQUIRED` 오류 |
| JSON이 아님                              | `CODEX_LOGIN_REQUIRED` 오류 |
| 토큰과 API 키가 모두 없음                | `CODEX_LOGIN_REQUIRED` 오류 |
| 토큰이 이미 만료됨                       | `CODEX_LOGIN_REQUIRED` 오류 |
| 토큰이 59분 뒤 만료됨                    | `CODEX_LOGIN_REQUIRED` 오류 |
| 토큰이 61분 뒤 만료됨                    | 시작한다                    |
| 만료 시각을 읽을 수 없고 9일 전에 갱신함 | `CODEX_LOGIN_REQUIRED` 오류 |
| 만료 시각을 읽을 수 없고 7일 전에 갱신함 | 시작한다                    |
| API 키로 로그인함                        | 시작한다                    |

### AI-PROVIDER-05 실행 중에는 호출할 때마다 로그인을 다시 확인한다

- 검증: unit
- 위험: 높음
- 전제: Codex 토큰의 만료가 9분 남았다.
- 조작: 진행 중인 실행이 Codex에 묻는다.
- 기대: Codex를 실행하지 않고 `CODEX_LOGIN_REQUIRED` 오류를 돌려준다. 11분 남았으면 실행한다.

### AI-PROVIDER-06 로그인이 필요하면 실행을 만들지 않고 할 일을 알려 준다

- 검증: unit
- 위험: 높음
- 조작: 로그인 정보가 없는 상태에서 AI를 허용해 `ade explore`와 `ade qa run`을 실행한다.
- 기대: 종료 코드가 1이고 표준 출력이 비어 있으며 `ade runs`의 목록이 비어 있다.

| AI     | 기대                                              |
| ------ | ------------------------------------------------- |
| Claude | 안내에 `claude setup-token`과 `.env.local`이 있다 |
| Codex  | 안내에 `codex login`이 있다                       |

### AI-PROVIDER-07 AI를 쓰지 않는 실행은 로그인을 확인하지 않는다

- 검증: unit
- 위험: 높음
- 전제: Claude 토큰과 Codex 로그인이 모두 없다.
- 조작: `ade explore --no-ai`, `--max-ai 0`인 탐색, `--ai` 없는 `ade qa run`, 확인할 항목이 없는 `ade qa run --ai`, `ade qa check`를 실행한다.
- 조작: AI 호출 한도를 모두 쓴 실행을 `ade resume`으로 이어서 한다.
- 기대: 여섯 명령 모두 로그인 안내 없이 끝난다.

### AI-PROVIDER-08 재개한 실행은 시작할 때의 AI에 묻는다

- 검증: unit
- 위험: 높음
- 조작: AI를 허용한 실행을 멈춘 뒤 `ade resume`으로 이어서 한다.

| 기록된 AI                       | 기대                                                 |
| ------------------------------- | ---------------------------------------------------- |
| Claude                          | Claude에 묻는다                                      |
| Codex                           | Codex에 묻는다                                       |
| 없음(고르기 전 버전에서 시작함) | Codex에 묻는다                                       |
| Library API로 직접 넣은 모델    | `MODEL_REQUIRED` 오류로 끝나고 다른 AI에 묻지 않는다 |

### AI-PROVIDER-09 멈춘 실행을 이어 갈 때도 로그인을 먼저 확인한다

- 검증: unit
- 전제: 멈춘 실행의 AI에 로그인 정보가 없다.
- 조작: 멈춘 실행에 아래 명령을 실행한다.

| 명령                    | 기대                                              |
| ----------------------- | ------------------------------------------------- |
| `ade resume`            | 로그인이 필요하다는 오류로 끝나고 실행은 그대로다 |
| `ade resolve --recheck` | 로그인이 필요하다는 오류로 끝나고 요청은 그대로다 |
| `ade resolve --defer`   | 로그인 없이 요청을 미룬다                         |
| `ade cancel`            | 로그인 없이 실행을 끝낸다                         |

### AI-PROVIDER-10 Claude는 프로젝트와 다른 프로그램에 접근하지 못한다

- 검증: unit
- 위험: 높음
- 조작: Claude를 실행하는 격리 규칙으로 저장소의 파일 읽기, 홈 폴더에 쓰기, 다른 프로그램 실행을 시도한다.
- 기대: macOS와 Linux에서 세 시도가 모두 거부된다.
- 기대: Claude에 전달한 환경 변수 중 비밀 값은 `CLAUDE_CODE_OAUTH_TOKEN` 하나이며, 실행 인자에는 토큰이 없다.

### AI-PROVIDER-11 Claude의 응답은 계약에 맞을 때만 쓴다

- 검증: unit
- 위험: 높음

| 응답                                      | 기대                             |
| ----------------------------------------- | -------------------------------- |
| 계약에 맞는 `structured_output`           | 분석 결과로 쓴다                 |
| 계약에 없는 항목이 든 `structured_output` | `CLAUDE_MALFORMED_RESPONSE` 오류 |
| `structured_output`이 없음                | `CLAUDE_MALFORMED_RESPONSE` 오류 |
| `is_error`가 참                           | `CLAUDE_MALFORMED_RESPONSE` 오류 |
| JSON이 아님                               | `CLAUDE_MALFORMED_RESPONSE` 오류 |

### AI-PROVIDER-12 직접 넣은 모델은 AI 선택의 영향을 받지 않는다

- 검증: unit
- 전제: Claude 토큰과 Codex 로그인이 모두 없다.
- 조작: Library API의 `createAgent({ model })`로 AI를 허용해 탐색한다.
- 기대: 넣은 모델에 묻고 로그인 오류가 없다.

### AI-PROVIDER-13 관리 화면에서도 로그인이 필요한 이유를 알려 준다

- 검증: unit
- 조작: 로그인 정보가 없는 상태에서 관리 화면의 탐색 시작 요청에 AI를 허용한다.
- 기대: 응답 코드가 409이고 메시지에 실행할 명령이 있다.

### AI-PROVIDER-14 지원하지 않는 운영체제에서는 지금처럼 AI 없이 탐색한다

- 검증: unit
- 전제: macOS와 Linux가 아닌 컴퓨터이고 로그인 정보가 없다.
- 조작: Claude와 Codex의 준비 상태를 확인한다.
- 기대: 로그인 오류 없이 시작하고, AI를 부르면 격리할 수 없다는 오류로 끝난다.

### AI-PROVIDER-15 프로젝트 공통 공급자 설정

- 검증: unit
- 위험: 높음
- 조작: ADE_AI_PROVIDER에 codex를 설정하고 CLI의 --provider로 claude를 선택하거나 옵션을 생략한다. 지원하지 않는 환경 값도 시험한다.
- 기대: 명시한 옵션, 환경, 기존 Claude 기본값 순으로 선택한다. 잘못된 선택은 AI 호출 전에 거부하고 다른 공급자로 재전송하지 않는다. 로컬 검사에는 인증이 필요 없다.

### AI-PROVIDER-16 AI QA 중단을 종료 코드로 알린다

- 검증: unit
- 위험: 높음
- 조작: AI QA에서 응답 실패로 항목이 누락되거나 실행이 중단된다.
- 기대: 보고서를 남기고 실패 코드로 종료한다. AI 없이 의도적으로 생략한 항목에는 적용하지 않는다.

### AI-PROVIDER-17 Linux에서는 필요한 파일만 보이는 곳에서 AI를 실행한다

- 검증: unit
- 위험: 높음
- 조작: Linux에서 `/usr/bin/bwrap`으로 Claude와 Codex를 실행하는 격리 규칙을 적용하고 아래 대상에 접근한다.

| 대상                                                      | 기대                                        |
| --------------------------------------------------------- | ------------------------------------------- |
| 호출마다 새로 만든 `/tmp/ade-model-*` 폴더                | 읽고 쓸 수 있으며 호출이 끝나면 사라진다    |
| CLI가 그 폴더에 쓴 프로그램                               | 실행할 수 없다. macOS에서도 같다            |
| CLI 실행 파일, 실행에 필요한 C 라이브러리                 | 읽기만 할 수 있다                           |
| 이름 해석 설정(`/etc/resolv.conf`), 공개 인증서           | 읽기만 할 수 있다                           |
| Codex의 `auth.json`                                       | Codex를 부를 때 그 파일 하나만 읽을 수 있다 |
| `auth.json` 옆의 다른 파일, 홈 폴더, 저장소, 셸           | 보이지 않는다                               |
| `/etc/passwd`, `/etc/ssl/private`, 사용자의 다른 프로세스 | 보이지 않는다                               |
| 네트워크                                                  | 모델에 묻기 위해 컴퓨터의 네트워크를 쓴다   |

- 기대: 폴더 밖에 새 마운트나 메모리 파일을 만들어 실행 금지를 피할 수 없다.
- 기대: 토큰은 환경 변수로만 전달하고 bwrap의 인자에 적지 않는다.

### AI-PROVIDER-18 Linux에서 격리할 수 없으면 AI를 실행하지 않는다

- 검증: unit
- 위험: 높음
- 조작: Linux에서 AI 분석을 시작하거나 진행 중인 실행이 AI에 묻는다.

| `/usr/bin/bwrap`의 상태                         | 기대                                                    |
| ----------------------------------------------- | ------------------------------------------------------- |
| 격리한 프로그램을 실행함                        | 로그인을 확인하고 시작한다                              |
| 파일이 없음                                     | `MODEL_SANDBOX_UNAVAILABLE` 오류. CLI를 시작하지 않는다 |
| 사용자 네임스페이스가 막혀 0이 아닌 코드로 끝남 | `MODEL_SANDBOX_UNAVAILABLE` 오류. CLI를 시작하지 않는다 |
| 파일이 없고 로그인 정보도 없음                  | `MODEL_SANDBOX_UNAVAILABLE` 오류                        |

- 기대: 시작할 때와 물을 때 모두 격리를 로그인보다 먼저 한 번 확인한다.
- 기대: 확인하는 동안 호출을 취소하면 `<공급자>_CANCELLED`, 호출의 제한 시간이 지나면 `<공급자>_TIMEOUT` 오류다.
- 기대: `PATH`의 다른 bwrap이나 격리하지 않은 실행으로 대신하지 않는다.

### AI-PROVIDER-19 npm으로 설치한 CLI는 이 컴퓨터용 실행 파일을 찾아 실행한다

- 검증: unit
- 조작: Linux에서 `PATH`의 `claude`와 `codex`를 찾는다.

| 설치된 형태                                                       | 기대                                          |
| ----------------------------------------------------------------- | --------------------------------------------- |
| 실행 파일이나 실행 파일을 가리키는 링크                           | 링크를 따라간 실행 파일을 쓴다                |
| npm 패키지 안의 `node_modules`에 Linux용 패키지가 있음            | Linux용 패키지의 실행 파일을 쓴다             |
| npm 패키지 옆에 Linux용 패키지가 있음                             | Linux용 패키지의 실행 파일을 쓴다             |
| `claude`의 Linux용 패키지가 따로 없음                             | 설치할 때 바꿔 넣은 `bin/claude.exe`를 쓴다   |
| `codex`의 Linux용 패키지가 따로 없고 npm 패키지의 `vendor`에 있음 | `vendor`의 실행 파일을 쓴다. macOS에서도 같다 |
| `codex`의 실행 파일이 어디에도 없음                               | 실행하지 않고 `CODEX_UNAVAILABLE` 오류        |

### AI-PROVIDER-20 격리 안에 bwrap이 없다는 Codex의 알림은 실패로 보지 않는다

- 검증: unit
- 조작: Codex가 답하기 전에 오류 항목을 출력한다.

| 오류 항목의 내용                                    | 기대                            |
| --------------------------------------------------- | ------------------------------- |
| `Codex could not find bubblewrap on PATH.`으로 시작 | 이어서 온 답을 분석 결과로 쓴다 |
| 다른 내용                                           | `CODEX_MALFORMED_RESPONSE` 오류 |

## 결정되지 않은 것

- Linux에서 네트워크 주소는 제한하지 않는다. macOS와 같으며, 격리한 CLI가 이 컴퓨터의 로컬 포트에도 연결할 수 있다.
- Claude에 묻는 모델은 `sonnet`으로 정했다. 사용자가 모델을 고르는 옵션은 요청이 없어 만들지 않았다.
