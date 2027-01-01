# 브라우저 자율 탐색

`ade qa explore`는 프로젝트가 작성한 코드로 화면의 상태를 읽고, 그 화면에서 할 수 있는 행동을 골라 시도하며 버그를 찾는다. 정해 둔 순서를 따르는 개발 E2E가 지나가지 않는 경로를 확인하는 데 쓴다.

AI를 사용하지 않는다. CI나 사람이 직접 부를 때만 실행되며 개발 중에는 자동으로 실행되지 않는다. 동작의 기준은 [명세](specs/browser-qa.md)에 있다.

## 한 번의 탐색

할 일 앱을 예로 들면 다음 과정을 반복한다.

1. 새 브라우저로 `/todos`를 연다. 프로젝트의 `observe`가 목록과 저장된 데이터를 읽어 `할 일 0개`라는 상태를 반환한다.
2. `actions`가 이 상태에서 가능한 행동을 반환한다: `추가`, `빠르게 두 번 추가`, `빈 제목 추가`.
3. ADE는 이번 실행에서 하지 않은 행동을 먼저 고른다. 여럿이면 이전 실행에서 적게 한 행동을, 그래도 같으면 씨앗에 따라 고른다.
4. 행동한 뒤 `observe`로 다시 읽고 `judge`로 불변조건을 확인한다. 화면의 스크립트 오류와 서버의 5xx 응답은 ADE가 항상 확인한다.
5. 이 상태의 행동을 모두 했으면 아직 할 일이 남은 상태로 가는 행동을 고른다. `추가`를 하면 `할 일 1개`가 되어 `첫 할 일 삭제`가 새 후보로 나타난다.
6. 불변조건이 깨지면 새 브라우저에서 같은 행동을 다시 한다. 또 깨지면 버그로 보고하고, 필요 없는 행동을 빼서 재현 순서를 줄인다.

삭제할 때 서버가 500을 반환하는 앱이라면 보고서에 이렇게 남는다.

```text
1. /todos 열기
2. 추가
3. 첫 할 일 삭제
기대: 서버가 500번대 오류로 응답하지 않는다.
실제: DELETE /api/todos/… → 500
```

`추가`와 `삭제`를 이 순서로 하라고 적은 곳은 없다. 상태마다 가능한 행동만 적으면 ADE가 순서를 찾는다.

## 프로젝트가 작성하는 파일

`.ade/browser-qa/index.mjs`가 진입점이다. 함께 쓰는 코드는 `.ade/browser-qa/lib/*.mjs`에 두고 상대 경로로 가져온다.

```js
import { same } from './lib/lists.mjs';

export default {
    version: 1,
    starts: ['/todos'],
    role: 'guest',
    allow: { steps: ['fill', 'click'], paths: ['/todos'] },
    invariants: [
        { id: 'list-stored', title: '화면의 목록이 저장된 목록과 같다', criterion: 'TODO-ADD-01' },
    ],
    async observe(qa) {
        const rows = await qa.see({ css: 'li span', atLeast: 0 });
        const { body } = await qa.data('/api/todos');
        const shown = rows.map(({ text }) => text);
        const own = shown.filter((text) => text.includes('{{unique}}'));
        return { screen: `할 일 ${Math.min(own.length, 2)}개`, shown, own, stored: body };
    },
    actions({ state }) {
        const last = Math.max(0, ...state.own.map((text) => Number(text.split(' ').at(-1))));
        const add = [
            {
                kind: 'fill',
                target: { role: 'textbox', name: '제목' },
                value: `우유 {{unique}} ${last + 1}`,
            },
            { kind: 'click', target: { role: 'button', name: '추가' } },
        ];
        const remove = state.own.slice(0, 1).map((inside) => ({
            id: '첫 할 일 삭제',
            steps: [{ kind: 'click', target: { role: 'button', name: '삭제', inside } }],
        }));
        return [{ id: '추가', steps: add }, ...remove];
    },
    judge({ after }) {
        if (same(after.shown, after.stored)) return [];
        return [
            {
                invariant: 'list-stored',
                expected: `저장된 할 일 ${after.stored.length}개`,
                actual: `화면의 할 일 ${after.shown.length}개`,
            },
        ];
    },
};
```

| 항목         | 뜻                                                                                       |
| ------------ | ---------------------------------------------------------------------------------------- |
| `starts`     | 방문을 시작할 경로. `allow.paths` 안에 있어야 한다                                       |
| `role`       | `{{account.id}}`와 `{{account.secret}}`에 쓸 계정의 역할. 생략하면 `guest`               |
| `allow`      | ADE가 지킬 범위. 쓸 수 있는 조작의 종류와 머물 수 있는 경로. 경로는 하위 경로를 포함한다 |
| `invariants` | 언제나 지켜져야 하는 조건. `criterion`은 명세의 조건 ID이고 생략할 수 있다               |
| `observe`    | 화면과 데이터를 읽어 상태를 반환한다. `screen`은 필수다                                  |
| `actions`    | 이 상태에서 시도할 행동을 반환한다. 빈 배열이면 이 방문을 끝낸다                         |
| `judge`      | 깨진 불변조건을 반환한다. 첫 화면에서는 `before`와 `action`이 `null`이다                 |

- `observe`에서는 `qa.see`, `qa.one`, `qa.data`, `qa.page`만 쓸 수 있다. 누르거나 입력하는 함수는 거부된다. 화면을 읽지 않고 반환한 상태는 판정에 쓰지 않는다.
- 조작의 종류는 `open`, `reload`, `back`, `click`, `double-click`, `hover`, `fill`, `select`, `press`, `resize`다.
- `actions`는 `state`와 함께 화면의 컨트롤인 `controls`와 ADE가 제안하는 `suggested`를 받는다. 제안은 반환해야 실행된다. 예를 들어 `suggested.filter(({ id }) => id === 'click button 목록 보기')`처럼 명시적으로 허용한 버튼만 고른다.
- 이 코드는 파일, 네트워크, 환경 변수를 쓸 수 없는 별도 프로세스에서 실행된다. Node.js 모듈과 패키지도 가져올 수 없다.

### 작성할 때 지킬 것

- **`screen`은 상태의 이름이다.** 행동이 달라지는 상태마다 다른 이름을 준다. 시각이나 무작위 값을 넣으면 모든 화면이 새 화면이 되어 탐색이 끝나지 않는다. 반복해야 나오는 버그는 `할 일 1개`, `할 일 2개`처럼 나눠서 찾는다.
- **행동의 `id`는 실행마다 같아야 한다.** 같은 이름으로 이력을 찾는다.
- **데이터에는 `{{unique}}`를 쓴다.** 방문마다 다른 값으로 바뀐다. 이번 방문에서 만든 데이터만 고르면 재현할 때도 같은 행동을 할 수 있다.
- **불변조건은 화면과 다른 근거를 비교한다.** 화면의 목록과 저장된 데이터, 합계와 항목처럼 언제나 맞아야 하는 관계를 적는다.

## 실행

폐기해도 되는 데이터로 앱을 띄운 뒤 실행한다. 이 컴퓨터가 아닌 주소에는 `--isolated`가 필요하다.

```sh
ade qa explore http://127.0.0.1:3000/todos --project .
```

| 옵션                    | 기본값   | 뜻                                                   |
| ----------------------- | -------- | ---------------------------------------------------- |
| `--project <폴더>`      | `.`      | `.ade/browser-qa/`가 있는 프로젝트                   |
| `--max-steps <n>`       | `100`    | 탐색할 행동의 수. 실패를 재현하는 행동은 세지 않는다 |
| `--max-duration-ms <n>` | `300000` | 탐색할 시간. 하던 조작이 끝나기를 기다릴 수 있다     |
| `--seed <n>`            | 무작위   | 고르는 순서를 되풀이한다. 결과에 적힌 값을 쓴다      |
| `--no-history`          |          | 이전 실행의 이력을 읽지도 쓰지도 않는다              |
| `--isolated`            |          | 다른 컴퓨터의 주소가 폐기용 환경임을 확인한다        |

이전 실행과 같은 순서로 고르려면 `--seed`와 `--no-history`를 함께 쓴다.

| 종료코드 | 판정         | 뜻                                                                      |
| -------: | ------------ | ----------------------------------------------------------------------- |
|      `0` | `passed`     | 행동을 했고 위반을 찾지 못했다                                          |
|      `1` | `failed`     | 재현된 버그가 있다. 표준 출력이 비어 있으면 설정 오류로 실행하지 못했다 |
|      `2` | `incomplete` | 확인하지 못한 것이 있어 통과로 볼 수 없다                               |

재현한 버그가 있으면 다른 조작이 중단돼도 `failed`가 우선한다. 재현된 버그가 없을 때는 다음 기준을 쓴다.

- 단계 수를 다 쓴 실행은 `StepLimit`으로 끝나고 `passed`가 될 수 있다. 결과의 `untried`에서 남은 행동의 수를 확인한다.
- 시간이 지나 끝난 실행은 `TimeLimit`이고 `incomplete`다. CI에서는 `--max-steps`를 먼저 채우도록 시간을 넉넉하게 준다.
- 재현되지 않은 위반, 중간에 멈춘 행동, `allow.paths` 밖으로 나간 행동, 프로젝트 코드의 실패도 `incomplete`다.

## Git과 CI

| 위치                                     | 내용                                  | 다루는 방법                                  |
| ---------------------------------------- | ------------------------------------- | -------------------------------------------- |
| `.ade/browser-qa/index.mjs`, `lib/*.mjs` | 프로젝트의 지원 코드                  | 커밋한다. 비밀 값을 적지 않는다              |
| `<data-dir>/browser-qa-history/`         | 행동별 해시와 횟수                    | 커밋하지 않는다. CI에서는 이 폴더만 캐시한다 |
| `<data-dir>/browser-qa-runs/<실행 ID>/`  | `report.json`, `report.md`, 화면 캡처 | 커밋하지 않는다. 공개하지 않는다             |

- 이력은 프로젝트의 실제 경로와 대상 호스트마다 나뉜다. CI에서 이력을 이어 쓰려면 저장소를 같은 경로에 받는다. 이 컴퓨터의 주소는 포트가 달라도 같은 대상으로 본다.
- 표준 출력과 로그에는 프로젝트가 적은 불변조건의 제목만 나온다. 화면·행동의 이름, 읽은 값, 문제의 내용은 보고서에만 있다.
- 알려진 계정의 비밀 값과 시작 주소의 토큰은 보고서에서도 가린다. 그 밖에 앱이 보여 주는 개인정보는 남을 수 있으므로 보고서를 CI 산출물로 올릴 때 접근 범위를 제한한다.

## 한계

- 모든 후보를 상태마다 한 번씩 시도하면 끝난다. 통과는 시도한 행동에서 위반을 찾지 못했다는 뜻이다.
- 위반이 나온 방문은 거기서 끝낸다. 그 뒤의 화면은 다른 길로 갈 수 있을 때만 탐색한다.
- 앱의 데이터를 되돌리지 않는다. 앞선 방문이 남긴 데이터를 다음 방문이 볼 수 있다.
- 찾은 버그를 다음 실행에서 먼저 재현하지 않는다. 고친 버그는 개발 E2E로 남긴다.
- macOS의 `sandbox-exec`나 Linux의 Bubblewrap이 없으면 실행하지 않는다.
