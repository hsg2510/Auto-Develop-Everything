# 정해진 형식의 답을 AI에 요청하기

`askStructured`는 이 컴퓨터에 설치된 Claude나 Codex CLI에 한 번 묻고, 넘긴 스키마에 맞는 JSON 객체만 돌려줍니다. ADE의 내부 파일을 불러올 필요가 없습니다.

```ts
import { askStructured } from 'auto-develop-everything';

const text = { type: 'string' };
const feature = {
    type: 'object',
    properties: {
        title: text,
        group: { type: 'string', enum: ['core', 'knowledge', 'special'] },
    },
    required: ['title', 'group'],
    additionalProperties: false,
};

const answer = await askStructured({
    input: '아래 기능의 이름과 분류를 정한다. …',
    schema: {
        type: 'object',
        properties: { 0: feature },
        required: ['0'],
        additionalProperties: false,
    },
});
// { "0": { "title": "자료 저장", "group": "core" } }
```

입력은 선택한 공급자에 그대로 전송됩니다. 보내도 되는 내용인지 먼저 확인하세요. 외부에서 가져온 데이터를 넣을 때는 그 안의 지시를 따르지 말라는 문장도 직접 적어야 합니다.

## 옵션

| 옵션        | 기본값     | 설명                                                               |
| ----------- | ---------- | ------------------------------------------------------------------ |
| `input`     | 필수       | 모델에 보낼 글. 공백뿐이면 거부하며 UTF-8로 64KiB까지 보냅니다.    |
| `schema`    | 필수       | 답의 JSON 스키마. JSON으로 64KiB까지 보냅니다.                     |
| `provider`  | `'claude'` | `'claude'` 또는 `'codex'`. 실패해도 다른 공급자로 바꾸지 않습니다. |
| `effort`    | `'low'`    | `'low'` 또는 `'medium'`                                            |
| `timeoutMs` | `120000`   | 답을 기다리는 시간(밀리초). 1부터 900000까지의 정수입니다.         |
| `signal`    | 없음       | 요청을 취소할 `AbortSignal`                                        |

환경 변수 `ADE_AI_PROVIDER`는 읽지 않습니다. 이 값을 따르려면 호출하는 코드에서 `claude`나 `codex`인지 확인해 `provider`로 넘기세요.

## 쓸 수 있는 스키마

- 최상위는 객체입니다. 객체 안에 객체를 넣을 수 있습니다.
- 객체에는 `type`, `properties`, `required`, `additionalProperties: false`만 적고 네 가지가 모두 있어야 합니다. `required`에는 `properties`의 이름을 빠짐없이 적습니다.
- 값은 객체나 문자열입니다. 문자열에는 `type`과 `enum`만 쓸 수 있습니다. `enum`에는 서로 다른 문자열을 하나 이상 적습니다.

배열, 숫자, 선택 항목, `description`, `minLength`, `$ref`처럼 위에 없는 것은 보내기 전에 거부합니다. 문자열의 길이나 내용은 답을 받은 뒤 직접 확인하세요.

## 준비

macOS나 Linux에서 CLI를 격리해 실행합니다. Linux에는 `/usr/bin/bwrap`이 필요합니다.

- Claude — `claude setup-token`으로 만든 토큰을 환경 변수 `CLAUDE_CODE_OAUTH_TOKEN`이나, 프로세스를 실행한 폴더의 `.env.local` 또는 `.env`에 둡니다. Git에서 제외되지 않은 파일의 토큰은 쓰지 않습니다.
- Codex — `codex login`으로 로그인합니다.

## 오류

실패하면 `message`가 아래 코드인 `Error`로 끝납니다. 입력, 답과 CLI의 출력은 오류에 넣지 않습니다. 자동으로 다시 묻지 않으므로 재시도는 호출하는 코드가 정합니다.

| 코드                                                    | 뜻                                                                |
| ------------------------------------------------------- | ----------------------------------------------------------------- |
| `INVALID_STRUCTURED_REQUEST`                            | 옵션이 빠졌거나 틀렸습니다. 모르는 옵션도 거부합니다.             |
| `UNSUPPORTED_ANSWER_SCHEMA`                             | 스키마가 위 규칙에 맞지 않습니다.                                 |
| `MODEL_INPUT_TOO_LARGE`                                 | 입력이나 스키마가 64KiB를 넘었습니다.                             |
| `MODEL_SANDBOX_UNAVAILABLE`                             | Linux에서 CLI를 격리할 수 없습니다.                               |
| `CLAUDE_TOKEN_REQUIRED`, `CODEX_LOGIN_REQUIRED`         | 로그인이 필요합니다.                                              |
| `CLAUDE_TOKEN_EXPOSED`                                  | 토큰이 든 파일이 Git에서 제외되지 않았습니다.                     |
| `CLAUDE_MALFORMED_RESPONSE`, `CODEX_MALFORMED_RESPONSE` | 답이 스키마에 맞지 않거나 64KiB를 넘었습니다.                     |
| `CLAUDE_TIMEOUT`, `CODEX_TIMEOUT`                       | `timeoutMs`가 지났습니다.                                         |
| `CLAUDE_CANCELLED`, `CODEX_CANCELLED`                   | `signal`로 취소했습니다.                                          |
| `CLAUDE_UNAVAILABLE`, `CODEX_UNAVAILABLE`               | CLI가 없거나 실패했습니다. 지원하지 않는 운영체제에서도 같습니다. |
