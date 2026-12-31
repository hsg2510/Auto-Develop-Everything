---
id: ADE-PACK
title: 외부 프로젝트용 개발 패키지
status: ready
roles: [guest]
code: [scripts/pack.ts, package.json, packages/adapters/runtime/ade.lock.json]
---

# 외부 프로젝트용 개발 패키지

## 목적

다른 프로젝트에서 ADE 저장소 없이 CLI와 SDK를 함께 사용한다.

## 범위 밖

- 공개 npm에는 배포하지 않는다. 사내 registry에 게시하는 절차는 [ADE-RELEASE](npm-release.md)가 맡는다.
- 대상 프로젝트 설정의 자동 변경은 프로젝트별 정책이 필요해 제외한다.

## 선행 조건

- Node.js 24.22.1 이상에서 의존성을 설치하고 빌드한다.

## 인수 조건

### ADE-PACK-01 배포 파일은 실행 코드와 사용 안내를 담는다

- 검증: e2e
- 조작: `pnpm pack:ade`로 만든 파일을 공백이 있는 임시 경로에 푼다.
- 기대: 관리 화면과 CLI, SDK 타입, 사용 안내와 명세 템플릿이 있으며 workspace 의존성, 테스트, 실행 기록은 없다.
- 기대: 배포 README에는 Linux의 격리 조건, 시스템 의존성 설치 옵션과 수동 로그인에 필요한 화면 연결이 적혀 있다.
- 기대: 이전 빌드가 남긴 개발 절차 파일은 새 빌드의 배포 파일에 들어가지 않는다.

### ADE-PACK-02 별도 프로젝트에서 CLI와 SDK를 독립적으로 쓴다

- 검증: e2e
- 조작: 별도 프로젝트에서 패키지의 CLI 도움말과 QA 검사를 실행하고 SDK로 탐색 목록과 QA 결과를 읽는다.
- 기대: 도움말에 explore가 보이고 실행 목록은 비어 있으며 두 QA 결과가 같다.

### ADE-PACK-03 저장소의 CLI는 그대로 작동한다

- 검증: e2e
- 조작: 저장소에서 기존 CLI로 도움말을 연다.
- 기대: explore와 serve가 보인다.

### ADE-PACK-04 배포 파일만으로 전용 QA agent를 준비한다

- 검증: e2e
- 위험: 높음
- 조작: 별도 프로젝트에서 패키지의 CLI로 `ade qa setup`과 `ade qa validate`를 실행한다.
- 기대: 전용 폴더의 작성 지침이 개발 스킬의 `references/qa-agent.md`와 같다.
- 기대: 격리된 실행 환경이 배포 파일에서도 작동하며 금지된 import의 이유를 알려 준다.
- 기대: 대상 프로젝트에 새 파일이 생기지 않는다.

### ADE-PACK-05 배포 파일이 실행기와 고정된 의존성을 담는다

- 검증: e2e
- 위험: 높음
- 조작: 패키지의 CLI로 별도 Git 프로젝트에 `ade project init --no-install`을 실행한다.
- 기대: 프로젝트의 `ade.lock.json`에 패키지의 의존성과 같은 버전이 있고 내려받는 패키지마다 무결성 값이 있다.
- 기대: CLI의 `--version`, package.json, `config.json`의 버전이 같다.

### ADE-PACK-06 배포 파일은 사내 registry에만 게시되도록 설정된다

- 검증: e2e
- 위험: 높음
- 조작: 만든 배포 파일과 저장소 루트의 package.json을 읽는다.
- 기대: 배포 파일의 `publishConfig.registry`가 사내 게시 주소이고 `private`이 없다.
- 기대: 저장소 루트의 `private`은 `true`다.

## 결정되지 않은 것

- 사내 registry에 게시하는 이름은 저장소의 auto-develop-everything을 그대로 쓴다.
