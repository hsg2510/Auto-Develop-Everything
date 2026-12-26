---
id: PAGE-FILES
title: 이름에 로그인·비밀번호가 들어간 화면 파일 받기
status: ready
roles: [developer]
code: [packages/adapters/playwright/network.ts, packages/adapters/playwright/addresses.ts]
---

# 이름에 로그인·비밀번호가 들어간 화면 파일 받기

## 목적

개발자가 `ade explore`를 실행하면, 화면을 이루는 스크립트와 스타일의 이름에 `auth`나 `password`가 들어 있어도 받아서 가입·로그인 화면을 실제 모습대로 기록한다. 요청만으로 상태를 바꿀 수 있는 주소는 계속 막는다.

## 범위 밖

- 이름 때문에 막힌 그림과 글꼴은 받지 않는다. 없어도 화면이 열리고, `<img>`는 로그아웃 주소를 부르는 데 쓰이기도 한다.
- 다른 서비스의 파일을 받는 규칙은 바꾸지 않는다.
- `fetch()`로 받는 번역 파일(`/locales/ko/auth.json`)은 계속 막는다. 데이터를 바꾸는 API 요청과 구별할 수 없다.
- 개발 서버가 스크립트로 주는 원본 파일(`/src/pages/Login.tsx`, `/src/login.css`)과 확장자가 없는 묶음 파일(`/bundles/login`)은 계속 막는다. 이번에는 배포된 서비스의 파일만 다룬다.

## 인수 조건

### PAGE-FILES-01 화면이 스크립트나 스타일로 부른 파일은 이름에 위험한 낱말이 있어도 받는다

- 검증: unit
- 위험: 높음
- 전제: 같은 사이트의 화면이 파일을 부른다.
- 조작: 화면을 연다.
- 기대: `--live-changes`로 실행해도 결과가 같다.

| 부르는 방법과 주소                                                  | 기대                   |
| ------------------------------------------------------------------- | ---------------------- |
| `import()`로 `/assets/AuthShell-B_sRiOaODk.js`                      | 파일이 서비스에서 온다 |
| `<link rel=modulepreload>`로 `/assets/passwordPolicy-DzG0K30--q.js` | 파일이 서비스에서 온다 |
| `<script>`로 `/_next/static/chunks/app/login/page-3f9a.js?v=2`      | 파일이 서비스에서 온다 |
| `<script>`로 `/_next/static/chunks/login.js?dpl=dpl_8Kq2`           | 파일이 서비스에서 온다 |
| `<script>`로 `/js/password.js?3f9a1c2e`                             | 파일이 서비스에서 온다 |
| `<script type=module>`로 `/assets/reset.mjs`                        | 파일이 서비스에서 온다 |
| `<link rel=stylesheet>`로 `/assets/login.css`                       | 파일이 서비스에서 온다 |

### PAGE-FILES-02 가입 화면이 나눠 받는 스크립트로 열리면 그 화면을 기록한다

- 검증: unit
- 위험: 높음
- 전제: ‘무료로 시작하기’ 링크를 누르면 `/assets/AuthShell-B_sRiOaODk.js`를 받고, 이 파일이 `/assets/passwordPolicy-DzG0K30--q.js`를 받는다. 하나라도 받지 못하면 ‘화면을 불러오지 못했어요’가 나온다.
- 조작: ‘무료로 시작하기’ 링크를 누른다.
- 기대: ‘회원가입’ 화면을 기록한다.

### PAGE-FILES-03 상태를 바꿀 수 있는 주소는 스크립트나 스타일로 불러도 막는다

- 검증: unit
- 위험: 높음
- 전제: 같은 사이트의 화면이 주소를 부른다.
- 조작: 화면을 연다.
- 기대: `--live-changes`로 실행해도 결과가 같다.

| 부르는 방법과 주소                              | 기대                            |
| ----------------------------------------------- | ------------------------------- |
| `<script>`로 `/logout`                          | 요청이 서비스에 도착하지 않는다 |
| `<script>`로 `/auth/callback`                   | 요청이 서비스에 도착하지 않는다 |
| `<script>`로 `/account/delete`                  | 요청이 서비스에 도착하지 않는다 |
| `<script>`로 `/logout?next=/app.js`             | 요청이 서비스에 도착하지 않는다 |
| `<script>`로 `/assets/app.js?action=logout`     | 요청이 서비스에 도착하지 않는다 |
| `<script>`로 `/items/remove.js?id=3`            | 요청이 서비스에 도착하지 않는다 |
| `<script>`로 `/items/remove.js?3`               | 요청이 서비스에 도착하지 않는다 |
| `<script>`로 `/users/5/delete.js?callback=done` | 요청이 서비스에 도착하지 않는다 |
| `<script>`로 `/unsubscribe.js?v=2&email=a`      | 요청이 서비스에 도착하지 않는다 |
| `<script>`로 `/assets/login.css`                | 요청이 서비스에 도착하지 않는다 |
| `<link rel=stylesheet>`로 `/logout`             | 요청이 서비스에 도착하지 않는다 |

### PAGE-FILES-04 스크립트나 스타일이 아닌 요청은 주소가 `.js`로 끝나도 막는다

- 검증: unit
- 위험: 높음
- 전제: 같은 사이트의 화면이 `/account/delete.js`를 부른다.
- 조작: 화면을 연다.
- 기대: `--live-changes`로 실행해도 결과가 같다.

| 부르는 방법        | 기대                            |
| ------------------ | ------------------------------- |
| `fetch()`          | 요청이 서비스에 도착하지 않는다 |
| `fetch()`로 `HEAD` | 요청이 서비스에 도착하지 않는다 |
| `fetch()`로 `POST` | 요청이 서비스에 도착하지 않는다 |
| `<img>`            | 요청이 서비스에 도착하지 않는다 |
| `<iframe>`         | 요청이 서비스에 도착하지 않는다 |

### PAGE-FILES-05 스크립트가 다른 주소로 넘기면 넘긴 곳을 요청하지 않는다

- 검증: unit
- 위험: 높음
- 전제: `/assets/login-moved.js`가 `/logout`으로 넘기는 응답을 준다.
- 조작: 이 파일을 `<script>`로 부르는 화면을 연다.
- 기대: `/assets/login-moved.js` 요청만 서비스에 도착하고 `/logout` 요청은 도착하지 않는다.

### PAGE-FILES-06 다른 서비스의 스크립트는 이름과 관계없이 막는다

- 검증: unit
- 위험: 높음
- 전제: 화면이 다른 서비스의 `/assets/login.js`를 `<script>`로 부른다. 사용자는 이 서비스를 허용하지 않았다.
- 조작: 화면을 연다.
- 기대: 다른 서비스에 요청이 도착하지 않는다.

## 결정되지 않은 것

- `<script>`로 부른 `/logout.js`나 `/users/5/delete.js`처럼 파일 이름 전체가 위험한 낱말이어도, 쿼리가 없거나 버전 표시뿐이면 받는다. `/js/login.js`처럼 흔한 화면 파일과 이름으로 구별할 수 없다. 데이터를 바꾸는 주소를 스크립트로 부르는 서비스는 보통 대상이나 `callback`을 쿼리로 넘기므로 그런 요청은 막힌다. 다른 서비스가 나오면 다시 정한다.
