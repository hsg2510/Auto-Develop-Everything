---
id: LOGIN-WINDOW
title: 전용 창에서 사용자가 직접 로그인하기
status: ready
roles: [developer]
code:
    [
        packages/adapters/playwright/login-window.ts,
        packages/adapters/playwright/runtime.ts,
        packages/contracts/autonomy.ts,
        packages/reporting/labels.ts,
        apps/cli/index.ts,
        apps/cli/messages.ts,
    ]
---

# 전용 창에서 사용자가 직접 로그인하기

## 목적

`ade explore` 중 로그인이 필요하면 개발자가 전용 브라우저 창에서 직접 로그인한다. 다른 데스크톱 도구는 필요하지 않다.

## 범위 밖

- Skydive 연동은 제거했다. Playwright가 창을 맨 앞으로 가져오므로 없어도 로그인할 수 있고, 공식 CLI가 확인되지 않았다. `ADE_SKYDIVE_CLI`를 설정해도 쓰지 않는다.

## 인수 조건

### LOGIN-WINDOW-01 사용자가 전용 창에서 로그인하면 세션을 인정한다

- 검증: unit
- 위험: 높음
- 전제: 로그인이 필요한 서비스이고 사용자가 로그인 창을 요청했다.
- 조작: 열린 창에서 `alice`로 로그인한다.
- 기대: 로그인하기 전에는 세션을 저장하지 않는다.
- 기대: 세션이 유효하고 로그인 방식은 `user`다.
- 기대: 창이 닫히고 다른 로그인 창을 열 수 있다.

### LOGIN-WINDOW-02 시험용 계정이 인증번호에서 막히면 같은 창에서 이어서 입력한다

- 검증: unit
- 위험: 높음
- 전제: 시험용 계정 `carol`은 로그인 뒤 인증번호를 묻는다.
- 조작: 열린 창에 인증번호를 직접 입력한다.
- 기대: 세션이 유효하고 로그인 방식은 `user`다.
- 기대: 로그인 요청과 인증번호 요청을 한 번씩만 보낸다.

### LOGIN-WINDOW-03 창에는 로그인 화면 하나만 있고 제목은 서비스의 것 그대로다

- 검증: unit
- 위험: 낮음
- 전제: 로그인 화면의 제목이 ‘Sign in’이다.
- 조작: 로그인 창을 연다.
- 기대: 탭은 하나다.
- 기대: 제목은 ‘Sign in’이다.

### LOGIN-WINDOW-04 Skydive로 로그인했던 예전 기록도 읽는다

- 검증: unit
- 위험: 보통
- 전제: 예전 실행의 세션 기록에 로그인 방식이 `skydive`로 저장되어 있다.
- 조작: 기록을 읽어 보고서의 문구를 만든다.
- 기대: 기록을 오류 없이 읽는다.
- 기대: 로그인 방식을 ‘Skydive 로그인 지원’으로 표시한다.

### LOGIN-WINDOW-05 화면 없는 Linux에서 창을 요청하면 연결 방법을 안내한다

- 검증: e2e
- 위험: 보통
- 조작: Linux에서 DISPLAY 없이 `resolve --login`을 실행한다.
- 기대: 화면 연결과 재시도 방법을 알린다. 요청은 대기 중이고 `--defer` 후 재개할 수 있다. 창이 필요 없는 탐색은 계속 지원한다.
