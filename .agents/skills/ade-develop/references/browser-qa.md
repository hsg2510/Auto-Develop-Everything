# 브라우저 QA 지원 코드 작성법

브라우저 QA는 CI에서 화면을 스스로 조작하며 테스트에 없는 조작 순서의 버그를 찾는다. `.ade/browser-qa/`의 코드는 이 프로젝트에서 **무엇을 해도 되는지**와 **무엇이 항상 참이어야 하는지**를 브라우저 QA에 알려 준다.

**개발 중에는 코드를 작성하고 고치기만 한다.** `ade qa explore <주소>`는 CI에서만 실행한다. 작성한 코드를 시험하려고 개발 중에 실행하지 않는다. CI가 아직 없으면 실행하지 못한 상태로 두고 사용자에게 알린다.

| 구분           | 고급 E2E(`.ade/qa/`)          | 브라우저 QA 지원 코드(`.ade/browser-qa/`) |
| -------------- | ----------------------------- | ----------------------------------------- |
| 확인하는 것    | 정해 둔 조작의 결과           | 실행할 때마다 고르는 조작 순서의 결과     |
| 코드에 적는 것 | 조작 순서, 판정, 주입할 결함  | 가능한 행동, 화면의 상태, 늘 지킬 규칙    |
| 실행 시점      | 개발 3단계와 마지막 코드 확인 | CI                                        |
| 버그를 찾으면  | 코드를 고치고 다시 실행한다   | 회귀 테스트나 고급 E2E로 옮긴다           |

## 공통 엔진과 프로젝트 코드의 역할

탐색하는 방법은 ADE runtime의 공통 엔진에 있고, 이 앱에만 해당하는 규칙은 `.ade/browser-qa/`에 있다. 엔진이 이미 하는 일을 프로젝트에 다시 만들지 않는다.

| 하는 일     | 공통 엔진(ADE runtime)                                           | 프로젝트 코드(`.ade/browser-qa/`)                   |
| ----------- | ---------------------------------------------------------------- | --------------------------------------------------- |
| 브라우저    | 열고 닫기, `steps`의 조작 실행, 화면 캡처                        | 조작을 `steps` 데이터로 적는다                      |
| 화면 읽기   | 컨트롤 목록(`controls`)과 읽기 함수(`qa.*`) 제공                 | `observe`에서 이 앱의 상태와 `screen` 이름을 정한다 |
| 행동 후보   | 누르기와 입력의 기본 후보(`suggested`) 제안                      | `actions`에서 허용할 행동만 골라 돌려준다           |
| 탐색 순서   | 이력과 시드에 따른 행동 선택, 단계·시간 한도                     | 같은 행동과 상태에 일관된 `id`와 `screen`을 쓴다    |
| 허용 범위   | `allow` 밖의 조작과 화면 거부                                    | `starts`, `allow`, `role`을 적는다                  |
| 판정        | 화면 오류(`page-error`)와 서버 오류(`server-error`)를 항상 확인  | `invariants`와 `judge`에 이 앱의 규칙만 적는다      |
| 버그와 보고 | 새 브라우저에서 재현, 재현 순서 줄이기, 판정, 보고서와 이력 저장 | 어긴 규칙의 `expected`와 `actual`을 알아보게 적는다 |

프로젝트 코드에서 Playwright나 다른 브라우저 도구를 직접 실행하지 않는다. 브라우저를 다루는 일은 모두 엔진을 거친다.

### 중복을 피하는 예

| 만들려는 것                                                  | 대신 할 일                                                      |
| ------------------------------------------------------------ | --------------------------------------------------------------- |
| 버튼을 찾아 누르는 `clickButton()` 함수                      | `steps`에 `{ kind: 'click', target }`을 적는다                  |
| 이미 한 행동을 기억하거나 무작위로 고르는 코드               | 지금 상태에서 허용한 행동만 돌려준다. 순서는 엔진이 정한다      |
| 처리되지 않은 스크립트 오류나 5xx 응답을 모으는 `judge` 규칙 | 엔진의 `page-error`와 `server-error` 판정을 쓴다                |
| 실패한 행동을 다시 해 보거나 보고서를 쓰는 코드              | 어긴 규칙만 돌려준다. 재현과 보고는 엔진이 한다                 |
| 여러 행동이 함께 쓰는 이 앱의 날짜·금액 계산                 | `.ade/browser-qa/lib/`에 둔다. 앱 고유 규칙이므로 중복이 아니다 |

단순히 누르거나 입력하는 행동은 `suggested`에서 골라 쓰면 `steps`를 다시 적지 않아도 된다. 이때도 허용할 `id`를 하나씩 적는다. `suggested`를 그대로 돌려주거나 위험한 것만 빼고 돌려주지 않는다.

```js
const allowed = new Set(['click button 목록 보기', 'click tab 완료']);

export default {
    // 다른 항목은 생략했다. 위에 적은 버튼과 탭만 시도한다.
    actions({ suggested }) {
        return suggested.filter(({ id }) => allowed.has(id));
    },
};
```

`suggested`의 `id`는 `click <역할> <이름>`이나 `fill <역할> <이름>`이다. 비활성 컨트롤과 역할·이름이 모두 겹치는 컨트롤은 들어 있지 않다. 입력값을 정하거나, 같은 이름의 버튼을 행으로 구분하거나, 여러 조작을 묶어야 하면 `steps`를 직접 적는다.

### 공통 기능이 빠져 있을 때

필요한 기능이 엔진에 없으면 먼저 이 앱에만 필요한지 본다.

- **이 앱에만 필요하다** → 위 분담 안에서 `.ade/browser-qa/`에 작성한다.
- **여러 프로젝트에 필요하다** → ADE 본체에 추가할 기능으로 사용자에게 제안한다. 필요한 상황, 지금 안 되는 것, 기대하는 동작을 적는다. 새 조작 종류, 새 읽기 함수, 모든 앱에 적용할 오류 검사가 그런 예다.

제안한 기능을 프로젝트 코드로 흉내 내지 않고, 그 때문에 확인하지 못하는 범위를 보고한다. 설치된 runtime(기본 경로 `~/.ade/runtime/`)과 다른 프로젝트의 파일은 고치지 않는다. 설치본은 여러 프로젝트가 함께 쓰므로, ADE 본체에서 고쳐 새 버전으로 받아야 한다.

## 언제 고치나

화면의 기능을 추가하거나 바꾸면 3단계에서 기능 코드와 함께 확인한다.

- 새 조작이 생겼다 → `actions`에 행동을 추가한다. 없어진 조작은 지운다.
- 새 화면이 생겼다 → `starts`에 시작 경로를 추가하고 `allow.paths`에도 적는다.
- 화면이 보여 주는 상태나 규칙이 달라졌다 → `observe`, `invariants`, `judge`를 고친다.
- 화면 동작이 그대로이거나 화면이 없다 → 고치지 않고 이유를 작업 계획에 적는다.

파일이 없는 프로젝트에서는 이번에 바꾸는 화면의 범위만 새로 작성한다. 기존 기능 전체를 한꺼번에 옮기지 않는다.

## 파일과 모듈

진입점은 `.ade/browser-qa/index.mjs`다. 함께 쓰는 함수는 `.ade/browser-qa/lib/<이름>.mjs`에 두고 상대 경로로 가져온다. 격리된 환경에서 실행하므로 Node 모듈, npm 패키지, 네트워크, 파일을 쓰지 않는다.

```js
export default {
    version: 1,
    starts: ['/todos'],
    // 여기에 없는 조작이나 화면은 ADE가 거부한다.
    allow: { steps: ['click', 'fill', 'reload'], paths: ['/todos'] },
    role: 'guest',
    invariants: [
        { id: 'count-matches', title: '남은 개수가 목록과 같다', criterion: 'TODO-LIST-02' },
        { id: 'add-keeps-others', title: '추가해도 다른 항목은 남는다', criterion: 'TODO-ADD-01' },
    ],
    async observe(qa) {
        const count = await qa.one({ css: '[data-count]' });
        const items = await qa.see({ css: '[data-todo]', atLeast: 0 });
        return {
            screen: items.length === 0 ? '목록 0개' : '목록 있음',
            items: items.map(({ text }) => text),
            count: count.text,
        };
    },
    // 이름으로 허용한 행동만 돌려준다. 삭제, 발송, 결제는 넣지 않았다.
    actions({ controls }) {
        const usable = (role, name) =>
            controls.some((item) => item.role === role && item.name === name && !item.disabled);
        const list = [{ id: 'reload', title: '새로고침', steps: [{ kind: 'reload' }] }];
        if (usable('button', '추가') && usable('textbox', '제목')) {
            const title = { role: 'textbox', name: '제목' };
            const add = { kind: 'click', target: { role: 'button', name: '추가' } };
            list.push(
                { id: 'add-empty', title: '빈 제목으로 추가', steps: [add] },
                {
                    id: 'add',
                    title: '할 일 추가',
                    steps: [{ kind: 'fill', target: title, value: '우유 사기 {{unique}}' }, add],
                }
            );
        }
        return list;
    },
    judge({ before, action, after }) {
        const found = [];
        if (after.count !== String(after.items.length))
            found.push({
                invariant: 'count-matches',
                expected: String(after.items.length),
                actual: after.count,
            });
        // 방문의 첫 화면에서는 before와 action이 null이다.
        if (before === null || action === null) return found;
        const lost = before.items.filter((item) => !after.items.includes(item));
        if (action.id === 'add' && lost.length > 0)
            found.push({
                invariant: 'add-keeps-others',
                expected: '기존 항목 유지',
                actual: '사라진 항목: ' + lost.join(', '),
            });
        return found;
    },
};
```

| 항목         | 적을 내용                                                                                                                                                                                       |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `starts`     | 탐색을 시작할 화면 경로. 하나 이상 적는다                                                                                                                                                       |
| `allow`      | 필수. 허용할 조작 종류(`steps`)와 조작해도 되는 화면 경로(`paths`). 둘 다 필요한 것만 적는다. `starts`의 경로도 `paths`에 넣는다                                                                |
| `role`       | 화면을 쓰는 역할. 명세의 `roles`와 같은 이름을 쓴다. 생략하면 `guest`다                                                                                                                         |
| `invariants` | 늘 지켜야 할 규칙. 명세에 근거가 있으면 `criterion`에 조건 ID를 적는다. 화면 오류(`page-error`)와 서버 오류(`server-error`)는 ADE가 항상 확인하므로 적지 않는다                                 |
| `observe`    | 지금 화면의 상태를 JSON으로 돌려준다. 읽기만 하며 조작하면 거부된다. 쓸 수 있는 읽기 함수는 [고급 E2E 작성법](qa-agent.md#observe가-쓸-수-있는-것)의 `qa.see`, `qa.one`, `qa.data`, `qa.page`다 |
| `screen`     | `observe`의 결과에 꼭 넣는 상태 이름. 이 이름마다 시도한 행동을 기억한다. 시각이나 무작위 값을 넣지 않고, 나눠서 시험할 상태만 `목록 0개`, `목록 있음`처럼 구분한다                             |
| `actions`    | 필수. `{ state, controls, suggested }`를 받아 `{ id, title, steps }`의 배열을 돌려준다. `controls`는 화면의 `{ role, name, disabled }`, `suggested`는 ADE가 제안하는 행동이다                   |
| `judge`      | 행동 전후의 상태를 비교해 어긴 규칙을 `{ invariant, expected, actual }`의 배열로 돌려준다. 없으면 빈 배열이다                                                                                   |

`steps`에 쓰는 조작은 `open`(`path`), `reload`, `back`, `click`·`double-click`·`hover`(`target`), `fill`(`target`, `value`), `select`(`target`, `option`), `press`(`key`), `resize`(`screen`: `phone`, `desktop`)다. `target`은 `{ role, name, inside? }`이고 이름이 겹치면 `inside`에 그 행이나 대화상자의 글자를 적는다. 값에 `{{unique}}`를 넣으면 방문마다 다른 글자가 된다.

## 행동을 정할 때

- **허용 목록으로 적는다.** `controls`와 `suggested`는 화면에서 찾은 후보일 뿐이다. 위험한 것을 빼는 방식으로 걸러 쓰지 않는다. 안전하다고 확인한 행동만 이름으로 적어 돌려준다. 나중에 생긴 버튼이 저절로 허용되면 안 된다.
- 결제, 메일·메시지 발송, 계정·권한 변경, 외부 연동, 되돌릴 수 없는 삭제는 넣지 않는다. 시험 환경에서 안전하다고 `.ade/develop.md`에 적혀 있을 때만 넣는다.
- `allow`는 마지막 안전장치다. 넓게 열어 두지 않는다. `click`을 허용하면 이름만으로 위험을 가릴 수 없으므로 `actions`에서도 이름을 확인한다.
- 행동 하나는 사용자가 한 번에 하는 일로 작게 나눈다. 정해진 긴 순서는 고급 E2E로 작성한다.
- 상태에 맞는 행동만 돌려준다. `id`는 같은 행동이면 늘 같게 둔다. 시각, 난수, 목록의 순번을 넣지 않는다.
- 빈 값, 취소, 새로고침, 뒤로 가기, 두 번 누르기, 화면 크기 변경처럼 순서가 섞이면 깨지기 쉬운 행동을 포함한다.

## 판정 규칙을 정할 때

- 명세의 `기대`나 입력 규칙에서 가져온다. 지금 화면에 나온 값을 정답으로 옮기지 않는다. 명세에 없는 규칙이면 인수 조건부터 추가한다.
- 어떤 순서로 조작해도 참이어야 하는 것을 적는다. 합계와 목록의 일치, 저장한 값의 유지, 취소한 뒤의 원래 상태가 좋은 예다.
- 특정 행동 뒤에만 참이면 `action.id`를 확인하고 비교한다.
- 관찰하지 못한 값을 통과로 처리하지 않는다. 화면이 비었을 때도 차이가 드러나야 한다.

## 개발을 끝내기 전에

1. 모듈마다 `node --check <파일>`로 문법을 확인하고, 코드를 읽어 행동과 규칙이 명세와 맞는지 대조한다. 브라우저는 열지 않는다.
2. 만든 파일을 Git에 공유한다. `.ade/.gitignore`가 모두 제외하는 프로젝트라면 아래처럼 **만든 파일만** 한 줄씩 끝에 더한다. `lib/`의 모듈은 파일마다 적는다. `!/browser-qa/**`처럼 폴더 전체를 열지 않고, 이미 있는 줄은 지우거나 바꾸지 않는다. 그 뒤 `git status`에서 의도한 파일만 새로 보이는지 확인한다.

    ```gitignore
    !/browser-qa/
    !/browser-qa/index.mjs
    !/browser-qa/lib/
    !/browser-qa/lib/todos.mjs
    ```

3. 비밀번호, 토큰, 실제 사용자 정보와 탐색 기록을 이 폴더에 두지 않는다.
4. 탐색 결과는 **CI에서 확인하지 않은 상태**로 보고한다.
