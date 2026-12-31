---
id: ADE-INIT
title: 프로젝트 개발 절차와 스킬 설치
status: ready
roles: [guest]
code: [apps/cli, scripts/workflow.ts, scripts/pack.ts, vitest.config.ts]
---

# 프로젝트 개발 절차와 스킬 설치

## 목적

개발자가 프로젝트 루트에서 한 번 실행해 Codex와 Claude Code에 같은 명세 기반 개발 절차를 설치한다.

## 범위 밖

- 전역 설정, 인증 정보와 QA 기록은 프로젝트 초기화 대상에서 제외한다.
- 사용자가 수정했거나 출처를 확인할 수 없는 스킬은 덮어쓰지 않는다.
- 이미 있는 CLAUDE.md에 AGENTS.md를 가져오는 문구를 넣는 일은 사용자가 정한 지침 구성을 바꾸므로 제외한다.

## 인수 조건

### ADE-INIT-01 배포 파일에서 두 도구의 개발 절차를 설치한다

- 검증: e2e
- 조작: 공백이 있는 프로젝트 경로에서 배포판의 `ade init`을 실행한다.
- 기대: `.agents/skills/ade-develop`와 `.claude/skills/ade-develop`에 SKILL.md, 예시 지도, 명세 작성법, 품질 검토, QA 지침, 전용 QA agent 작성법과 명세 템플릿이 생긴다.
- 기대: AGENTS.md와 CLAUDE.md가 각각 해당 스킬을 가리키며 docs/specs/\_template.md가 생긴다.
- 기대: `ade qa check`의 명세 수는 0이다.

### ADE-INIT-02 기존 프로젝트의 지침을 유지하고 재설치를 생략한다

- 검증: e2e
- 조작: AGENTS.md와 CLAUDE.md가 있는 폴더에서 저장소 CLI의 `init`을 두 번 실행한다.
- 기대: 기존 내용 뒤에 안내가 한 번만 추가된다. 두 번째 결과의 created와 updated는 빈 배열이다.
- 기대: 기존 package.json의 사용자 값과 다른 스킬은 그대로다.

### ADE-INIT-03 충돌이 있으면 설치 전에 중단한다

- 검증: e2e
- 조작: 다음 상태에서 `ade init`을 실행한다.
- 기대: 종료 코드 1과 충돌 경로를 알리고 기존 파일과 외부 폴더를 변경하지 않는다. 새 안내 파일도 만들지 않는다.

| 상태                    | 기대                                |
| ----------------------- | ----------------------------------- |
| 다른 내용의 Claude 스킬 | .claude/skills/ade-develop/SKILL.md |
| 외부 폴더로 연결된 docs | docs                                |
| 파일로 존재하는 .agents | .agents                             |

### ADE-INIT-04 줄바꿈이 달라져도 설치 내용을 유지한다

- 검증: e2e
- 조작: 설치한 스킬과 지침을 CRLF로 변환한 뒤 다시 초기화한다.
- 기대: 파일을 바꾸지 않고 성공한다.

### ADE-INIT-05 쓰기 실패 원인을 해결한 뒤 설치를 재개한다

- 검증: e2e
- 조작: 쓰기 권한이 없는 docs/specs 폴더에서 초기화한 뒤 쓰기 권한을 복구하고 다시 실행한다.
- 기대: 첫 실행은 종료 코드 1로 실패 경로와 재실행 방법을 알린다. 재실행은 빠진 파일을 만들고 기존 안내를 중복 추가하지 않는다.

### ADE-INIT-06 TypeScript 프로젝트에 품질 도구를 준비한다

- 검증: e2e
- 조작: 아래 프로젝트 루트에서 `ade init --skip-install`을 실행한다.
- 기대: TypeScript 프로젝트에는 누락된 tsconfig.json, eslint.config.mjs, .prettierrc, .prettierignore를 만들고 package.json에 typecheck, lint, lint:fix, format, format:check, check와 개발 의존성을 추가한다. 설치 명령은 실행하지 않는다.

| 경우                                      | 기대                                                   |
| ----------------------------------------- | ------------------------------------------------------ |
| src/main.tsx만 존재                       | private 프로젝트를 만들고 strict 모드를 켠다           |
| typescript 개발 의존성이 존재             | 기존 버전을 유지하고 품질 도구를 추가한다              |
| tsconfig.json만 존재                      | 기존 설정을 유지하고 품질 도구를 추가한다              |
| JS 소스와 node_modules의 타입 선언만 존재 | 테스트 환경은 설치하고 TypeScript 품질 설정은 생략한다 |

### ADE-INIT-07 사용자가 정한 설정을 우선한다

- 검증: e2e
- 조작: 기존 스크립트, 의존성, ESLint 및 Prettier 설정이 있는 TypeScript 프로젝트에 두 번 설치한다.
- 기대: 기존 값과 파일이 유지되고 중복 설정이 생기지 않는다. 두 번째 실행의 created와 updated는 빈 배열이다.

### ADE-INIT-08 기본 실행으로 개발 의존성을 설치한다

- 검증: e2e
- 조작: TypeScript 프로젝트에서 설치 명령이 실패하도록 한 뒤 원인을 해결하고 다시 초기화한다.
- 기대: 첫 실행은 종료 코드 1과 재시도 방법을 알린다. 다시 실행하면 패키지 관리자를 통해 설치를 재시도한다. 설치 스크립트는 비활성화한다.

### ADE-INIT-09 잘못된 프로젝트 정보를 덮어쓰지 않는다

- 검증: e2e
- 조작: 손상된 package.json이 있는 TypeScript 프로젝트에서 초기화한다.
- 기대: 종료 코드 1과 package.json 경로를 알리고 새 지침 파일을 만들지 않는다.

### ADE-INIT-10 기존 ESLint 설정 형식에 맞춰 도구를 선택한다

- 검증: e2e
- 조작: ESLint 버전을 지정하지 않은 프로젝트에 초기화한다.
- 기대: 새 설정은 ESLint 10을 사용한다. 구형 설정만 있으면 기존 설정을 유지하고 해당 형식을 기본 지원하는 ESLint 8과 TS 확장자를 지정한다.

### ADE-INIT-11 도구 선언을 추가하면 설치된 간접 의존성이 있어도 설치한다

- 검증: e2e
- 조작: node_modules에 모든 도구가 이미 있지만 프로젝트에 직접 선언되지 않은 상태에서 초기화한다.
- 기대: 잠금 파일을 맞추도록 설치를 한 번 실행하고 두 번째 초기화에서는 생략한다.

### ADE-INIT-12 명시한 Yarn 버전에 맞는 설치 옵션을 사용한다

- 검증: e2e
- 조작: packageManager가 yarn@4.0.0인 프로젝트에 초기화한다.
- 기대: 빌드 단계를 생략하는 옵션으로 설치한다.

### ADE-INIT-13 단위 테스트와 브라우저 테스트를 따로 실행한다

- 검증: e2e
- 조작: 새 프로젝트에서 `ade init --skip-install`을 실행한다.
- 기대: Vitest와 @playwright/test를 개발 의존성으로 선언하고 test, test:unit, e2e, test:e2e 스크립트를 만든다. Vitest는 e2e 폴더를 제외하며 Playwright는 tests/e2e에서 Chromium으로 실행한다.

| 프로젝트            | 기대                                                                                         |
| ------------------- | -------------------------------------------------------------------------------------------- |
| src/main.ts         | vitest.config.mts, playwright.config.ts와 tests/unit/ade.test.ts, tests/e2e/ade.spec.ts 생성 |
| package.json만 존재 | 설정과 테스트를 mjs로 만들고 TypeScript 품질 도구는 추가하지 않는다                          |
| main.js만 존재      | private 패키지와 mjs 테스트 환경을 만든다                                                    |
| 빈 폴더             | 스킬과 명세 템플릿만 설치한다                                                                |

### ADE-INIT-14 기존 테스트 실행 방식을 유지한다

- 검증: e2e
- 조작: 기존 테스트 설정과 스크립트, 사용자 작성 테스트, 지정한 도구 버전이 있는 프로젝트에서 두 번 초기화한다.
- 기대: 기존 내용을 유지하고 대체 설정을 중복 생성하지 않는다. Vite 설정만 있을 때도 별도 Vitest 설정으로 가리지 않는다.

### ADE-INIT-15 Chromium을 준비하고 설치 실패를 복구한다

- 검증: e2e
- 조작: 프로젝트의 Playwright CLI가 Chromium 설치에 실패하도록 한 뒤 복구하고 다시 초기화한다.
- 기대: 실패할 때 종료 코드 1로 재시도 방법을 알린다. 패키지가 이미 있어도 재시도한다. `--skip-browser` 또는 `--skip-install`이면 브라우저를 설치하지 않는다.

### ADE-INIT-16 예제 경로가 외부로 연결되면 중단한다

- 검증: e2e
- 조작: tests가 외부 디렉터리를 가리키는 심볼릭 링크인 프로젝트에서 초기화한다.
- 기대: tests 경로와 종료 코드 1을 반환하며 프로젝트와 외부 폴더에 새 파일을 만들지 않는다.

### ADE-INIT-17 기존 tsconfig가 src만 포함해도 생성한 테스트를 린트한다

- 검증: e2e
- 조작: src만 포함하는 tsconfig.json이 있고 ESLint 설정이 없는 프로젝트에서 초기화하고 ESLint를 실행한다.
- 기대: 기존 tsconfig.json은 그대로이며 새 테스트와 설정 파일의 타입 기반 린트가 통과한다.

### ADE-INIT-18 설치가 중단된 후에도 예제 파일을 복구한다

- 검증: e2e
- 조작: 생성된 설정만 있고 예제 파일이 빠진 프로젝트에서 다시 초기화한다.
- 기대: 누락된 예제가 복구되고 이미 수정한 테스트는 유지된다.

### ADE-INIT-19 다른 작업 사본의 테스트를 현재 프로젝트에서 실행하지 않는다

- 검증: e2e
- 조작: 현재 프로젝트의 단위 테스트와 .claude/worktrees, .worktrees, worktrees 아래 별도 작업 사본의 실패하는 테스트를 함께 둔다.
- 기대: ADE 저장소와 새 Vitest 설정은 루트에 있는 세 작업 사본 폴더를 제외하고 현재 프로젝트의 단위 테스트를 실행한다.

### ADE-INIT-20 CLAUDE.md를 새로 만들면 기존 AGENTS.md의 지침을 가져온다

- 검증: e2e
- 조작: 아래 파일이 있는 프로젝트에서 `ade init --skip-install`을 두 번 실행한다.
- 기대: CLAUDE.md에 ADE 안내가 한 번 있다. 두 번째 결과의 created와 updated는 빈 배열이다.

| 경우                                        | 기대                                                    |
| ------------------------------------------- | ------------------------------------------------------- |
| AGENTS.md에 `# 팀 규칙`이 있음              | CLAUDE.md의 첫 줄이 `@AGENTS.md`다                      |
| AGENTS.md에 `# 팀 규칙`과 ADE 안내가 있음   | CLAUDE.md의 첫 줄이 `@AGENTS.md`다                      |
| AGENTS.md가 없음                            | CLAUDE.md에 `@AGENTS.md`가 없다                         |
| AGENTS.md에 공백만 있음                     | CLAUDE.md에 `@AGENTS.md`가 없다                         |
| AGENTS.md에 ADE 안내만 있음                 | CLAUDE.md에 `@AGENTS.md`가 없다                         |
| AGENTS.md와 .claude/CLAUDE.md에 지침이 있음 | CLAUDE.md에 `@AGENTS.md`가 없다                         |
| AGENTS.md와 CLAUDE.md에 지침이 있음         | CLAUDE.md의 기존 첫 줄이 그대로이고 `@AGENTS.md`가 없다 |

### ADE-INIT-21 양쪽 개발 스킬에 IOD와 GoF를 설치한다

- 검증: unit
- 위험: 높음
- 조작: 새 프로젝트에서 초기화하고 두 스킬의 절차, 템플릿과 참조 파일을 연다.
- 기대: 예시와 명세 뒤에 규모별 IOD와 GoF 패턴 검토가 있고 진입 판정 뒤 구현한다. 일곱 번째 단계에서 코드 지도를 갱신한다. 필요한 파일이 두 경로 모두에 존재한다.

### ADE-INIT-22 이전 배포본의 스킬을 안전하게 갱신한다

- 검증: unit
- 위험: 높음
- 조작: 수정하지 않은 직전 배포본과 사용자가 편집한 배포본에 각각 다시 초기화한다.
- 기대: 원본과 일치하는 구버전 파일과 지침만 갱신하며 반복해도 중복되지 않는다. 충돌하면 사용자 내용을 보존한다.
