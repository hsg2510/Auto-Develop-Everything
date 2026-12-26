---
id: BUSY-COMPUTER
title: 바쁜 컴퓨터에서도 결과를 잃지 않기
status: ready
roles: [developer]
code:
    [
        packages/adapters/playwright/chromium.ts,
        packages/adapters/playwright/login-window.ts,
        packages/adapters/playwright/observation.ts,
        packages/adapters/playwright/shot.ts,
        packages/adapters/playwright/turns.ts,
        packages/adapters/qa-browser/runtime.ts,
    ]
---

# 바쁜 컴퓨터에서도 결과를 잃지 않기

## 목적

개발자가 다른 작업으로 바쁜 컴퓨터에서 `ade`를 실행해도, 이미 끝난 로그인이나 읽을 수 있는 화면을 컴퓨터가 느리다는 이유로 놓치지 않는다.

## 범위 밖

- 브라우저 프로세스가 끝나는 시간을 줄이지 않는다. 운영체제와 Chromium이 정하는 일이다. 남은 프로세스는 `ade`가 끝날 때 Playwright가 함께 끝낸다.
- 요소 하나를 읽는 제한 시간 500ms는 바꾸지 않는다.

## 인수 조건

### BUSY-COMPUTER-01 브라우저가 닫히면 그 프로세스가 끝나기를 기다리지 않는다

- 검증: unit
- 위험: 보통
- 전제: 브라우저가 닫혀 연결이 끊긴 뒤에도 프로세스가 끝나지 않는다.
- 조작: 브라우저를 쓰는 일을 마친다.

| 브라우저        | 기대                                                |
| --------------- | --------------------------------------------------- |
| 로그인 창       | 로그인 결과를 돌려주고, 다음 로그인 창을 열 수 있다 |
| 탐색용 브라우저 | 닫는 일이 끝난다                                    |
| QA용 브라우저   | 닫는 일이 끝난다                                    |

### BUSY-COMPUTER-02 요소가 많은 화면은 요소를 20개씩 나눠 묻는다

- 검증: unit
- 위험: 높음
- 전제: 화면에 문단 400개와 버튼 700개가 있다.
- 조작: 화면을 연다.
- 기대: 버튼 700개가 모두 컨트롤로 기록된다.
- 기대: 답을 기다리는 요소는 한 번에 20개까지다. 먼저 물은 요소가 뒤에 물은 요소 때문에 제한 시간을 넘기지 않는다.
- 기대: 한 요소라도 답하지 않으면 지금처럼 화면을 읽지 못했다고 알린다.
