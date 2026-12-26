---
id: ADE-PACK
title: 외부 프로젝트용 개발 패키지
status: ready
roles: [guest]
code: [scripts/pack.ts, package.json]
---

# 외부 프로젝트용 개발 패키지

## 목적

다른 프로젝트에서 ADE 저장소 없이 CLI와 SDK를 함께 사용한다.

## 범위 밖

- 공개 배포와 대상 프로젝트 설정의 자동 변경은 배포 권한과 프로젝트별 정책이 필요해 제외한다.

## 선행 조건

- Node.js 24.22.1 이상에서 의존성을 설치하고 빌드한다.

## 인수 조건

### ADE-PACK-01 배포 파일은 실행 코드와 사용 안내를 담는다

- 검증: e2e
- 조작: `pnpm pack:ade`로 만든 파일을 공백이 있는 임시 경로에 푼다.
- 기대: 관리 화면과 CLI, SDK 타입, 사용 안내와 명세 템플릿이 있으며 workspace 의존성, 테스트, 실행 기록은 없다.

### ADE-PACK-02 별도 프로젝트에서 CLI와 SDK를 독립적으로 쓴다

- 검증: e2e
- 조작: 별도 프로젝트에서 패키지의 CLI 도움말과 QA 검사를 실행하고 SDK로 탐색 목록과 QA 결과를 읽는다.
- 기대: 도움말에 explore가 보이고 실행 목록은 비어 있으며 두 QA 결과가 같다.

### ADE-PACK-03 저장소의 CLI는 그대로 작동한다

- 검증: e2e
- 조작: 저장소에서 기존 CLI로 도움말을 연다.
- 기대: explore와 serve가 보인다.

## 결정되지 않은 것

- 공개 이름은 정하지 않았다. 로컬 설치 이름은 저장소의 auto-develop-everything을 쓴다.
