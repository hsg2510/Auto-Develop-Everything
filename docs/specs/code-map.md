---
id: CODE-MAP
title: 프로젝트 개발 코드 지도
status: ready
roles: [developer]
code:
    [
        apps/cli/code-map.ts,
        apps/cli/map-html.ts,
        packages/bootstrap/map.ts,
        packages/adapters/model-cli/summary.ts,
        packages/adapters/qa-files/map.ts,
    ]
---

## 목적

프로젝트 개발을 마칠 때 명세에서 구현 파일과 검증 근거로 이동한다.

## 인수 조건

### CODE-MAP-01 검증된 프로젝트 코드 지도 생성

- 검증: unit
- 위험: 높음
- 조작: QA가 완료된 프로젝트에서 ade code-map을 실행한다. 검증이 빠진 상태에서 다시 실행한다.
- 기대: 기본 실행은 AI 없이 docs/code-map.html에 명세, 구현 경로, 인수 조건과 검증 근거를 연결한다. 준비된 명세가 없거나 검증이 실패한 경우, 기존 사용자 파일과 충돌할 때는 덮어쓰지 않는다.

### CODE-MAP-02 공급자별 설명 생성

- 검증: unit
- 위험: 높음
- 조작: --ai로 공급자를 선택하고 정상 응답과 잘못된 응답을 각각 전달한다.
- 기대: 선택한 공급자에게만 명세의 제목과 조건 제목을 보낸다. 유효한 설명만 표시하고 실패하면 이전 지도를 보존한다.

### CODE-MAP-03 브라우저에서 검증 근거로 이동

- 검증: e2e
- 위험: 보통
- 조작: 휴대폰 폭에서 코드 지도 HTML을 열고 기능명과 명세 링크를 선택한다.
- 기대: 선택한 항목으로 이동하고 명세와 구현 파일, 검증 테스트의 경로를 확인할 수 있다. 긴 경로가 화면 너비를 넘지 않는다.
