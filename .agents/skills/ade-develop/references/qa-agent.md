# 고급 E2E 작성법

고급 E2E는 **이 프로젝트만을 위해 작성한 브라우저 검사 코드**다. 이전 버전에서는 ‘전용 검사’, ‘전용 QA agent’라고 불렀다. 명세, 코드, 위험, 기존 테스트를 읽은 작성자(코딩 에이전트나 AI)가 쓰고, 프로그램이 실제 앱에서 믿을 만한지 확인한 뒤 등록한다. 등록한 검사는 AI 없이 실행한다.

개발 3단계에서 단위 테스트, 일반 E2E와 함께 작성하고 바로 실행한다. 정해 둔 조작의 결과를 확인하는 테스트이며 자율 탐색이 아니다. CI의 탐색에 쓰는 코드는 [브라우저 QA 지원 코드](browser-qa.md)에 따로 작성한다.

원본은 프로젝트의 `.ade/qa/`에 둔다. 등록본, 작업 중인 `draft/`와 실행 기록은 프로젝트 밖의 전용 폴더에 있으며 기본 위치는 `~/.ade/projects/`다. 아래 명령은 원본을 `draft/`로 복원하고 시작하며, 고치던 `draft/`는 덮어쓰지 않는다. 등록한 뒤 `ade project save`로 원본에 저장하고 커밋 대상에 포함한다. 출력의 `ignored`에 파일이 나오면 Git이 제외한 것이므로 함께 나온 규칙을 확인한다. `.ade/ade.mjs`가 있는 프로젝트에서는 `ade` 대신 `node .ade/ade.mjs`로 실행한다.

## 처음 작성하고 등록할 때

```sh
ade qa setup --project .                        # 자료(brief)와 작성할 자리(draft)를 준비
# draft/에 검사를 작성
ade qa validate --project .                     # 앱 없이 형식, 근거, 예시를 확인
ade qa validate --project . http://127.0.0.1:3000   # 앱에서 정상과 결함을 확인하고 등록
ade project save                                # 등록한 검사를 .ade/qa/ 원본에 저장
ade project e2e http://127.0.0.1:3000           # 전체 실행
```

명세가 `ready`이고 `route`가 있어야 화면 조건이 `brief`에 나온다. 첫 화면이 초안이면 구현과 단위 테스트를 마친 직후 `ready`로 바꾸고 이어서 진행한다.

등록 후에는 [고급 E2E의 실행 순서](qa.md#고급-e2e의-실행-순서)를 따른다. 실행 전 `ade qa sync --e2e`로 변경을 확인하고, 전체 실행이 통과하면 다시 `ade qa sync --e2e`로 막는 항목이 없는지 확인한다.

앱은 **버려도 되는 데이터**로 띄운다. 등록할 때 같은 화면을 여러 번 열고 조작한다. 로그인 값이 주소의 해시에 있으면 그대로 붙인다. 값은 브라우저가 처음 들어갈 때만 쓰고 어디에도 남기지 않는다. 비밀번호로 로그인하면 `ADE_LOGIN_ID_<역할>`, `ADE_LOGIN_SECRET_<역할>` 환경 변수로 넘긴다.

`ade qa setup <주소> --ai`는 작성과 등록까지 선택한 공급자에게 맡긴다. 명세와 관련 코드가 공급자에게 전달되므로 사용자가 허용한 경우에만 쓴다.

## 작성 전에 읽을 것

1. `brief/brief.md` — 조건, 위험, 구현 파일, API 경로, 기존 테스트, 지금 할 일
2. 명세의 `code`에 적힌 화면과 API 코드 — 어떤 이름의 컨트롤을 어떤 순서로 쓰는지, 화면이 어떤 데이터를 받는지
3. 기존 테스트 — 확인된 예시와 시험 데이터

읽으면서 조건마다 “이 기능이 어떻게 망가지면 사용자가 손해를 보는가”를 정한다. 그 답이 `risk`와 `faults`가 된다. 여러 화면을 한 가지 방식으로 비교하는 검사는 만들지 않는다.

## 검사 모듈

`draft/checks/<id>.mjs` 하나가 검사 하나다. 함께 쓰는 함수는 `draft/lib/<이름>.mjs`에 두고 상대 경로로 가져온다. Node 모듈, npm 패키지, 네트워크, 파일은 쓸 수 없다.

```js
import { minutes } from '../lib/time.mjs';

export default {
    id: 'schedule-start', // 파일 이름과 같다
    title: '저장된 시작 시간과 화면의 시간이 같다',
    covers: ['FLOW-01'],
    risk: '예약이 다른 시간에 실행되어 발송을 놓친다.',
    start: '/flow',
    role: 'guest',
    evidence: [
        // 명세의 ‘기대’를 그대로 옮긴다
        { criterion: 'FLOW-01', quote: '시작 시간 입력에 저장된 시간이 보인다' },
        // 확인된 예시가 있으면 더한다
        { criterion: 'FLOW-01', quote: '"start": "09:30"', file: 'tests/test_schedule.py' },
    ],
    reads: ['web/src/Flow.tsx'],
    accepts: [{ name: '같은 시간', seen: { shown: '09:30', saved: '09:30' } }],
    rejects: [
        { name: '다른 시간', breaks: 'FLOW-01', seen: { shown: '09:00', saved: '09:30' } },
        { name: '빈 입력', breaks: 'FLOW-01', seen: { shown: '', saved: '09:30' } },
    ],
    faults: [
        {
            kind: 'data',
            name: '화면이 다른 시간을 받음',
            breaks: 'FLOW-01',
            path: '/api/schedule',
            edits: [{ at: ['start'], set: '23:59' }],
        },
        {
            kind: 'page',
            name: '입력이 비어 있음',
            breaks: 'FLOW-01',
            css: 'input[type=time]',
            change: { to: 'value', value: '' },
        },
    ],
    async observe(qa) {
        const input = await qa.one({ label: '시작 시간' });
        const { body } = await qa.data('/api/schedule');
        return { shown: input.value, saved: body.start };
    },
    judge({ shown, saved }) {
        const right = minutes(saved) !== null && minutes(shown) === minutes(saved);
        return right
            ? []
            : [{ criterion: 'FLOW-01', expected: saved || '저장된 시간', actual: shown || '없음' }];
    },
};
```

- `observe`는 앱을 조작하고 본 것을 JSON으로 돌려준다. 옳고 그름을 정하지 않는다.
- `judge`는 그 JSON만 받는다. 다른 프로세스에서 실행되므로 변수를 나눠 쓸 수 없다. 위반이 없으면 빈 배열, 있으면 `{ criterion, expected, actual }`의 배열을 돌려준다. `expected`는 빈 문자열일 수 없다.
- 화면과 서버 데이터를 비교할 때는 `qa.see`나 `qa.one`으로 읽은 값과 `qa.data`로 읽은 값을 함께 돌려준다. 둘이 같이 틀릴 수 있으므로 명세의 기대값이나 검사가 입력한 값과도 비교한다.
- 시계, 난수, 실행 순서에 따라 답이 달라지면 안 된다. 날짜가 필요하면 화면이나 API에서 관찰한다.

### `observe`가 쓸 수 있는 것

| 함수                                                              | 하는 일                                                                                                    |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `qa.see(query)`                                                   | 보이는 요소의 배열. `tag`, `type`, `text`, `value`, `option`, `checked`, `disabled`, `attributes`          |
| `qa.one(query)`                                                   | 하나만 있어야 하는 요소. 없거나 여럿이면 실행을 멈춘다                                                     |
| `qa.data(path)`                                                   | 화면과 같은 권한으로 API를 직접 읽는다. `{ status, body }`. 넣은 결함의 영향을 받지 않는다                 |
| `qa.page()`                                                       | `{ path, title, outline, signals }`. `signals`는 화면 오류와 서버 오류                                     |
| `qa.click(target)`, `qa.doubleClick(target)`, `qa.hover(target)`  | 조작. `target`은 `{ role, name, inside? }`이고 이름이 겹치면 `inside`에 그 행이나 대화상자의 글자를 적는다 |
| `qa.fill(target, value)`, `qa.select(target, option)`             | 입력과 목록 선택                                                                                           |
| `qa.press(key)`                                                   | `Enter`, `Escape`, `Space`, `Tab`, `ArrowDown`, `ArrowUp`                                                  |
| `qa.open(path)`, `qa.reload()`, `qa.back()`, `qa.resize('phone')` | 이동과 화면 크기(`phone`, `desktop`)                                                                       |
| `qa.unique`                                                       | 방문마다 다른 문자열. 새로 만드는 데이터의 이름에 붙인다                                                   |
| `qa.account.id`, `qa.account.secret`                              | `role`의 시험용 계정. 실제 값은 브라우저만 안다                                                            |

`query`는 `role`(과 `name`), `label`, `css` 가운데 하나를 쓴다. `within`에 CSS를 적으면 그 안에서만 찾는다. `atLeast`는 기다릴 최소 개수로 기본값이 1이고 3초까지 기다린다. 없는 상태를 확인할 때는 `atLeast: 0`을 쓰되, 화면이 다 그려졌다는 근거를 먼저 관찰한다. 이름과 레이블은 전체가 일치해야 한다.

## 근거, 예시, 결함

**근거(`evidence`)** — 조건마다 명세의 `기대` 문장을 하나 이상 그대로 인용한다. 프로그램이 원문과 대조한다. `file`에는 기존 테스트나 확인된 예시만 적는다. 구현 파일은 정답의 근거가 될 수 없다. 지금 화면에 나온 값을 정답으로 옮기지 않는다.

**예시(`accepts`, `rejects`)** — `judge`가 옳고 그름을 가리는지 앱 없이 확인한다. 틀린 예시는 `covers`의 조건마다 하나 이상 필요하다. 관찰한 값을 모두 비운 입력도 위반이어야 한다. 비교할 것이 없다는 이유로 통과시키면 등록되지 않는다.

**결함(`faults`)** — 프로그램이 앱에 넣는 고장이다. 조건마다 하나 이상 필요하고, 검사는 결함마다 해당 조건의 위반을 보고해야 한다.

- `kind: 'data'`는 화면이 받는 JSON 응답을 바꾼다. `at`은 고칠 위치이며 `'*'`는 목록의 모든 항목이다. 화면이 `fetch`로 받는 데이터에 쓴다. 데이터와 화면의 일관성을 확인하는 검사에 알맞다.
- `kind: 'page'`는 `css`로 찾은 요소를 바꾼다. `change`는 `{ to: 'text', text }`, `{ to: 'value', value }`, `{ to: 'checked', checked }`, `{ to: 'disabled', disabled }`, `{ to: 'removed' }` 중 하나다.
- 결함이 화면이나 응답을 실제로 바꾸지 못했거나, 위반을 보고하는 대신 실행이 멈추면 검출로 세지 않는다. 요소가 사라지는 결함이면 `qa.one` 대신 `qa.see({ …, atLeast: 0 })`로 관찰한다.

## `draft/agent.json`

```json
{ "version": 1, "excluded": [], "defects": [] }
```

- `excluded` — 브라우저에서 관찰한 값으로 판정할 수 없는 조건. `{ "id": "FLOW-04", "reason": "…" }`. 작성하기 어렵다는 이유로 쓰지 않는다. 제외한 조건은 보고서에 남는다.
- `defects` — **앱이 명세와 달라** 정상 실행에서도 위반이 나오는 검사. `{ "check": "schedule-start", "reason": "…" }`. 명세를 다시 읽고 검사가 맞다고 확인했을 때만 적는다. 앱을 고치기 전까지 실행할 때마다 실패로 나온다.

## 거부됐을 때

`validate`가 이유를 알려 준다. **판정을 느슨하게 하거나 결함을 지워서 통과시키지 않는다.**

| 알림                                 | 할 일                                                              |
| ------------------------------------ | ------------------------------------------------------------------ |
| 인용한 문장을 찾지 못했다            | 명세의 `기대`를 다시 읽고 그대로 옮긴다                            |
| 틀린 예시에서 위반을 찾지 못했다     | `judge`가 그 차이를 비교하도록 고친다                              |
| 아무것도 보지 않아도 통과한다        | 화면이 그려졌다는 값도 관찰하고, 비어 있으면 위반으로 판정한다     |
| 결함을 놓쳤다                        | 그 결함이 바꾸는 값을 `observe`가 읽는지 확인한다                  |
| 결함이 화면이나 응답을 바꾸지 못했다 | `path`나 `css`, `at`이 실제 앱과 맞는지 확인한다                   |
| 지금 앱에서 위반을 보고한다          | 명세와 앱을 비교해 검사를 고치거나 `defects`에 적는다              |
| 결과가 일정하지 않다                 | 앞선 방문의 데이터에 영향받는지, 저장이 끝났는지 확인하고 관찰한다 |

등록하지 못하면 쓰던 검사가 그대로 남는다.

## 바뀐 뒤에

`ade qa sync --e2e`가 할 일을 나눈다. 구현만 바뀐 검사는 주소를 주거나 `ade project e2e <주소>`를 실행하면 정상과 결함을 다시 확인해 갱신한다. 명세가 바뀐 검사는 실행하지 않으며, 바뀐 문장을 읽고 `draft/`의 검사를 고쳐 다시 `validate`한다. 고치지 않은 검사는 등록되지 않는다.

아직 검사가 없는 `검증: qa`인 조건과 QA 확인 항목은 `deferred`로 나온다. CI의 브라우저 QA가 확인할 항목이므로 검사를 억지로 만들지 않는다. 이미 작성한 검사가 다루는 조건이면 명세가 바뀌거나 입증이 오래됐을 때 계속 막는다.

실행 판정이 `passed`일 때만 등록한 검사를 모두 확인한 것이다. `incomplete`는 검사가 없는 조건, 오래된 검사, 끝까지 실행하지 못한 검사가 있다는 뜻이다. 테스트 제목으로만 확인된 조건은 `tested`에 따로 나온다.

`sync`와 실행 판정은 `tested`, `excluded`인 조건에 화면 검사가 필요한지 판단하지 않는다. 기능을 추가하거나 바꿨으면 [고급 E2E 작성과 갱신](qa.md#고급-e2e-작성과-갱신)에 따라 설계와 검사를 대조한다.
