---
id: WORKTREE-SETUP
title: 새 worktree 준비
status: ready
roles: [developer]
code: [scripts/setup-worktree.sh, paseo.json]
---

# 새 worktree 준비

## 목적

개발자가 macOS와 Linux에서 같은 설정으로 worktree를 만들고, 만든 직후 ADE를 개발할 수 있다.

## 범위 밖

- Node.js, pnpm, 운영체제 패키지를 설치하지 않는다. `sudo`를 쓰지 않고 쉘 프로필도 바꾸지 않는다. 컴퓨터 전체에 영향을 주는 일은 개발자가 정한다.
- Linux에서 Chromium에 필요한 시스템 라이브러리를 검사하지 않는다.
- Windows는 지원하지 않는다.

## 선행 조건

- Node.js와 pnpm 또는 Corepack이 설치돼 있다. 필요한 버전은 `package.json`의 `engines.node`와 `packageManager`, `.nvmrc`에서 읽는다. 아래 예시는 각각 24.22.1 이상, 10.33.0, 24.22.1일 때다.

## 인수 조건

### WORKTREE-SETUP-01 Paseo는 저장소의 스크립트만 부른다

- 검증: unit
- 위험: 보통
- 조작: `paseo.json`과 `.prettierignore`를 읽는다.
- 기대: 준비 명령은 `bash scripts/setup-worktree.sh` 하나다.
- 기대: `paseo.json`은 2칸 들여쓰기이고 형식 검사에서는 루트의 이 파일만 제외한다.

### WORKTREE-SETUP-02 프로젝트 루트에서 네 단계를 차례로 실행한다

- 검증: unit
- 위험: 높음
- 전제: 프로젝트 경로에 공백이 있고 현재 폴더는 프로젝트 밖이다.
- 조작: 스크립트를 실행한다.
- 기대: `pnpm install --frozen-lockfile`, `pnpm exec playwright install chromium`, `pnpm build`, `pnpm exec ade --help` 순서로 프로젝트 루트에서 실행한다.
- 기대: 브라우저를 설치할 때만 `PLAYWRIGHT_SKIP_BROWSER_GC=1`을 넘겨 다른 worktree의 브라우저를 지우지 않는다.

### WORKTREE-SETUP-03 단계가 실패하면 바로 멈춘다

- 검증: unit
- 위험: 높음
- 조작: 네 단계 중 하나가 종료 코드 7로 끝난다.
- 기대: 다음 단계를 실행하지 않고 종료 코드 7로 끝나며 실패한 명령을 알려 준다.

### WORKTREE-SETUP-04 지원하는 Node.js를 고른다

- 검증: unit
- 위험: 높음
- 조작: PATH와 nvm에 있는 Node.js를 바꿔 가며 스크립트를 실행한다.

| Node.js 설치 예시                         | 기대     |
| ----------------------------------------- | -------- |
| PATH 24.22.1 · nvm 24.22.1                | 24.22.1  |
| PATH 24.22.3 · nvm 24.22.1                | 24.22.3  |
| PATH 26.15.0 · nvm 없음                   | 26.15.0  |
| PATH 24.22.0 · nvm 24.22.1                | 24.22.1  |
| PATH 9.99.99 · nvm 24.22.1                | 24.22.1  |
| PATH 없음 · nvm 24.22.1, 24.22.3          | 24.22.1  |
| PATH 없음 · nvm 20.20.0, 24.22.3, 26.13.1 | 24.22.3  |
| PATH 없음 · nvm 24.9.0, 24.22.3, 24.100.0 | 24.100.0 |

- 기대: 표의 마지막 열에 적힌 버전으로 네 단계를 실행한다.
- 기대: nvm에서는 `.nvmrc`와 같은 버전을 먼저 고르고, 없으면 주 버전이 같은 것 중 가장 높은 버전을 고른다.
- 기대: `NVM_DIR`를 먼저 찾고, 없으면 `~/.nvm`을 찾는다.

### WORKTREE-SETUP-05 쓸 수 있는 Node.js가 없으면 설치 방법을 알려 준다

- 검증: unit
- 위험: 보통
- 조작: nvm이 없거나, nvm에 20.20.0, 24.22.0, 26.13.1만 있을 때 실행한다.
- 기대: 종료 코드 1로 끝나고 필요한 버전과 `nvm install 24.22.1`을 알려 준다. 네 단계는 하나도 실행하지 않는다.

### WORKTREE-SETUP-06 쓸 수 있는 pnpm을 고르고 빌드 안에서도 같은 pnpm을 쓴다

- 검증: unit
- 위험: 높음
- 조작: pnpm의 위치를 바꿔 가며 스크립트를 실행한다.

| pnpm 설치 예시                                                  | 기대            |
| --------------------------------------------------------------- | --------------- |
| PATH 밖에서는 12.21.0, 프로젝트 안에서 10.33.0 · 다른 위치 없음 | PATH의 pnpm     |
| PATH 9.15.0 · 다른 위치 `PNPM_HOME`의 10.33.0                   | `PNPM_HOME`     |
| PATH 9.15.0 · 다른 위치 `PNPM_HOME/bin`의 10.33.0               | `PNPM_HOME/bin` |
| PATH 9.15.0 · 다른 위치 `~/.local/share/pnpm`의 10.33.0         | 그 폴더의 pnpm  |
| PATH 없음 · 다른 위치 Corepack이 실행하는 pnpm 10.33.0          | `corepack pnpm` |

- 기대: 표의 마지막 열에 적힌 pnpm으로 네 단계를 실행한다.
- 기대: 프로젝트 루트에서 확인한 버전의 주 버전이 `packageManager`보다 낮으면 쓰지 않는다.
- 기대: 스크립트가 만든 임시 파일은 끝날 때 지운다.

### WORKTREE-SETUP-07 쓸 수 있는 pnpm이 없으면 설치 방법을 알려 준다

- 검증: unit
- 위험: 보통
- 조작: pnpm 9.15.0만 있고 Corepack이 없을 때 실행한다.
- 기대: 종료 코드 1로 끝나고 필요한 버전과 설치 안내 주소를 알려 준다. 네 단계는 하나도 실행하지 않는다.

### WORKTREE-SETUP-08 Homebrew는 macOS에서만 찾는다

- 검증: unit
- 위험: 낮음
- 전제: Node.js와 pnpm이 Homebrew 폴더에만 있다.
- 조작: macOS와 Linux에서 스크립트를 실행한다.
- 기대: macOS에서는 네 단계를 마치고, Linux에서는 WORKTREE-SETUP-05처럼 끝난다.
