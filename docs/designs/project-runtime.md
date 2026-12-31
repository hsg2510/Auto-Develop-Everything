# 프로젝트별 버전 고정과 QA 원본 인터페이스 설계

- 관련 명세 [ADE-PROJECT](../specs/project-runtime.md), [QA-AGENT](../specs/qa-agent.md)
- 설계 수준과 선택 이유 — 전체. 설치본, 프로젝트 원본, 등록본의 소유자가 나뉘고 저장 위치가 바뀐다.
- 구현 진입 판정 — **진입 가능**

## 전체 흐름

```text
Git: .ade/config.json · ade.mjs · ade.lock.json · qa/{agent.json, checks, lib}
        │ node .ade/ade.mjs <명령>
        ▼
실행기 ─ 배포 파일 검색(없으면 사내 registry) → SHA-256·SHA-512 → 잠금 파일로 npm ci → ~/.ade/runtime/<버전>/ → CLI
        ▼
~/.ade/projects/<키>/ ─ draft · versions · current.json · runs · data · backups · origin.json

원본 ──restore──▶ draft ──validate <주소>──▶ 등록본 ──save──▶ 원본
원본 ──project qa <주소>──▶ 검증·등록 ──▶ 실행
```

신뢰의 출발점은 Git에 있는 SHA-256과 잠금 파일이다. 배포 파일은 메모리에 읽어 해시를 확인하고 같은 바이트를 풀기 때문에 확인한 뒤 파일이 바뀌어도 영향이 없다.

## 인수 조건과 호출 계약

| 인수 조건 ID   | 호출자 → 책임 모듈                   | 공개 진입점과 타입 선언 위치                                           | 검증 방법                             |
| -------------- | ------------------------------------ | ---------------------------------------------------------------------- | ------------------------------------- |
| 01–03, 17      | CLI → adoption → 배포 파일·설정 포트 | `ProjectSetup.init`, `update`, `packages/application/ports/project.ts` | 임시 Git 프로젝트와 시험용 배포 파일  |
| 04–09, 21      | 실행기                               | `ensureRuntime`, `packages/adapters/runtime/launcher.ts`               | 실제 프로세스와 의존성 없는 배포 파일 |
| 10, 11, 18, 19 | CLI → bootstrap → qa-agent-files     | `dataFolder`, `AgentStorePort.inherit`                                 | 실제 CLI와 임시 `ADE_HOME`            |
| 12, 13, 15     | adoption → quality, AgentStorePort   | `Originals.restore`, `save`, `draftMove`, `standingOf`                 | 결정표 단위 테스트, 저장소 어댑터     |
| 14             | CLI → adoption → QaAgentWorkshop     | `ProjectQa.run`                                                        | 실제 Chromium e2e                     |
| 16             | adoption → ProjectAppPort            | `ProjectAppPort.start`                                                 | 실제 자식 프로세스                    |
| 23, 26         | CLI → adoption → 배포 파일·설정 포트 | `AdeArchivePort.fetch`, `packages/application/ports/project.ts`        | 실제 CLI와 TLS로 흉내 낸 registry     |
| 24, 25         | 실행기                               | `readPin`, `findArchive`, `ensureRuntime`                              | 실제 프로세스와 npm, 접속 호스트 기록 |
| 20             | CLI → qa-browser                     | `installChromium`                                                      | 실제 설치                             |

- 입력과 전제 — 설정과 배포 파일은 외부 입력이다. 실행기는 필요한 필드만 직접 검증하고 CLI는 `projectConfigSchema`로 검증한다. 모르는 필드는 유지한다.
- 상태 소유자와 불변식 — `~/.ade/runtime/`은 실행기만 바꾼다. 원본은 `init`, `update`, `save`만 바꾼다. 등록본은 기존대로 AgentStore의 rename 한 번으로 바뀐다. `origin.json`은 지금까지 본 원본의 다이제스트 목록과 draft의 출발점을 기억한다.
- 한 번이라도 원본이었던 내용만 덮어쓸 수 있다. draft와 등록본에 같은 규칙을 적용하면 편집 중인 내용과 저장하지 않은 등록본을 구분할 수 있다.

| 실패 조건                  | 호출자가 받는 결과          | 실패 후 남는 상태                | 처리 주체와 복구 방법                           |
| -------------------------- | --------------------------- | -------------------------------- | ----------------------------------------------- |
| 배포 파일 없음·해시 불일치 | 찾은 위치와 두 해시         | 설치본 유지                      | 사용자가 파일을 놓고 다시 실행                  |
| npm 실패, 시험 실행 실패   | 실패한 단계                 | 임시 폴더 삭제, 다른 버전 유지   | 네트워크를 확인하고 다시 실행                   |
| 설치본 손상                | 다시 설치 또는 손상 안내    | 손상된 폴더 보관                 | 실행기                                          |
| 같은 버전의 다른 배포 파일 | 충돌 안내                   | 설치본 유지                      | 사용자가 버전이나 `ADE_HOME`을 바꾼다           |
| 갱신 중 설치 실패          | 실행기의 오류               | 프로젝트 파일 유지               | 다시 update                                     |
| 이전 원본을 등록한 채 저장 | `QA registration outdated`  | 원본·등록본 유지                 | `project qa`로 재등록하거나 `--replace`         |
| 저장하지 않은 등록본       | `QA registration not saved` | 등록본·원본·draft 유지           | `save` 또는 `restore --discard-draft` 후 재등록 |
| 원본이 그 사이에 바뀜      | `QA originals changed`      | 원본 유지                        | 합친 뒤 `save`, 또는 `--replace`                |
| 앱 기동 실패               | `Project app …` 오류        | 프로세스 그룹과 폐기용 폴더 정리 | 프로젝트의 기동 명령을 확인                     |

| registry 응답 없음·404 | 사내망 확인 또는 버전 확인 | 설치본과 프로젝트 유지 | 사용자가 연결이나 버전을 확인하고 다시 실행 |
| registry 고정값이 잘못됨 | 고칠 필드 이름 | 연결하지 않음 | Git에서 설정을 되돌리거나 `project update` |

## 사내 registry로 고정하기 (0.8.0)

- 설정에 `registry`와 `integrity`를 더한다. `registry`가 있으면 실행기는 이 컴퓨터의 배포 파일을 먼저 찾고 없을 때만 registry에서 받는다. `url`은 쓰지 않는다.
- 허용하는 주소는 실행기에 적힌 사내 읽기 주소 하나다. 파일 주소는 이름과 버전으로 만들고 registry 응답의 `dist.tarball`은 쓰지 않는다. 리다이렉트를 따라가지 않으므로 다른 호스트로 갈 길이 없다.
- 버전을 고정할 때 registry의 `dist.integrity`와 받은 파일의 SHA-512를 비교하고, 같은 바이트로 계산한 SHA-256을 함께 적는다. 이후에는 Git에 있는 두 값만 믿는다.
- 잠금 파일에는 npm 공개 주소가 그대로 있다. 이전 버전의 배포 파일과 같은 형식을 유지하기 위해서다. 실행기가 공개 주소를 사내 주소로 바꿔 의존성을 직접 받고 SHA-512를 확인한 뒤, 설치용 사본의 주소를 그 로컬 파일로 바꿔 `npm ci --offline`에 넘긴다. npm이 registry의 리다이렉트를 따라 다른 호스트로 가는 것을 막기 위해서다. 그 밖의 주소는 설치가 끝난 버전을 다시 실행할 때도 거부한다.
- npm은 사용자·전역 `.npmrc` 없이 실행한다. `npm_config_*` 환경 변수는 cache만 남긴다. 다른 registry나 토큰이 섞이지 않는다.
- `registry`가 없는 설정은 0.7.0과 똑같이 처리한다. 이때 `integrity`는 프로젝트가 직접 더한 값으로 보고 검사하거나 바꾸지 않는다.
- 고정하는 방법은 마지막에 명시한 인자가 정한다. `--archive`는 같은 내용이어도 배포 파일로, `--registry-version`은 registry로 바꾼다. 인자 없는 `update`는 지금 방법을 유지한다. 0.7.0 이하의 실행기는 `registry`를 모르므로 `--registry-version`은 0.8.0부터 받는다.
- 변경 순서 — 실행기 → `AdeArchivePort.fetch` → `ProjectSetup` → CLI. 포트의 구현체는 `AdeArchives` 하나이고 테스트 대역은 `adoption.test.ts`에 있다.

## GoF 디자인 패턴 결정

- Proxy 채택 — 실행기 `.ade/ade.mjs`가 고정한 CLI 앞에서 설치와 확인을 맡고 같은 인자를 전달한다. 호출자는 버전과 설치 위치를 몰라도 된다.
- Facade 채택 — `ProjectQa`가 복원, 앱 기동, 검증, 실행의 순서를 하나의 호출로 묶는다. 각 단계는 기존 `QaAgentWorkshop`과 새 포트가 맡는다.
- Memento 미적용 — 이전 등록 버전이 이미 불변 폴더로 남고, 지워질 수 있는 draft와 원본은 `backups/`에 복사하면 충분하다.
- Strategy 미적용 — 배포 파일을 찾는 방법은 순서가 있는 위치 목록 하나로 표현된다. 위치마다 달라지는 동작이 없다. 0.8.0의 registry도 목록 끝의 내려받기 한 갈래라서 구현체를 나누면 파일 하나로 복사되는 실행기만 커진다.
- 검증 시나리오 — 0.6.0과 0.7.0의 실제 배포 파일로 같은 실행기가 두 버전을 실행한다.

## 의존 관계와 영향 범위

- 의존 방향과 이유 — cli → bootstrap → adoption → ports ← runtime, qa-agent-files. 원본 규칙은 quality(domain)에 둔다.
- 실행기는 프로젝트에 복사되는 파일 하나다. Node 내장 모듈만 가져오며 다른 ADE 모듈을 쓰지 않는다. 프로젝트 키의 규칙은 0.6.0의 전용 폴더 이름과 같고, 두 구현이 같은지 테스트로 확인한다.
- 호환성 — 전용 폴더의 기본 위치가 `~/.ade/qa-agents/`에서 `~/.ade/projects/`로 바뀐다. 0.6.0으로 고정한 프로젝트는 이전 위치를 계속 쓴다. 0.7.0은 이전 위치의 등록본과 draft를 처음 한 번 복사하며, 다시 0.6.0으로 돌아가도 이전 등록본이 남아 있다. 0.6.0으로 도입할 때는 복사하지 않고, 나중에 이전 폴더에서 등록한 검사는 합치지 않고 위치만 알린다. 직접 정한 위치는 그대로 쓴다.
- 설치의 임시 폴더 이름에 프로세스 번호를 넣는다. 잠금이 겹쳐도 진행 중인 다른 설치를 지우지 않는다.
- 실행기는 프로젝트 루트로 이동한 뒤 CLI를 실행한다. 0.6.0을 포함한 모든 버전에서 `--project`의 기본값과 자료 위치가 같은 프로젝트를 가리킨다. 상대 경로 인자는 프로젝트 루트를 기준으로 읽는다.
- 도입한 프로젝트에서만 탐색 자료의 기본 위치가 `~/.ade/projects/<키>/data`로 바뀐다. 이전 `.ade`의 자료는 남아 있고 `--data-dir .ade`로 읽는다.
- `AgentStorePort.seal`과 `Validator`에 검증할 파일을 직접 넘기는 선택 인자를 더한다. draft를 거치지 않으므로 편집 중에도 원본을 검증할 수 있다.
- 병렬 개발 — 한 명이 구현한다.

## 구현 진입 전 검증 기록

| 검증 항목                  | 근거                                                                                       |
| -------------------------- | ------------------------------------------------------------------------------------------ |
| 인수 조건과 검증 방법      | 26개 조건을 위 표에 연결했다                                                               |
| GoF 패턴 결정              | Proxy는 실행기, Facade는 `ProjectQa`에 연결했다                                            |
| 상태 소유권과 불변식       | 설치본, 원본, draft, 등록본마다 쓰는 주체를 하나로 정했다                                  |
| 입력·결과·실패 처리        | 위 실패 표                                                                                 |
| 의존 방향과 외부 작업 대체 | `pnpm check:deps`와 포트 대역                                                              |
| 호출자 영향과 작업 경계    | `createQaWorkshop`, `createQaAgent`, `createAgent`의 저장 위치를 정하는 호출자를 확인했다  |
| 계약 선언 검사             | `packages/contracts/project.ts`, `packages/application/ports/project.ts`를 `tsc -b`로 확인 |

- 미결정 사항과 해결 방법 — 명세의 ‘결정되지 않은 것’에 고른 값을 적었다.

## 0.9.0 Linux 브라우저와 로그인

- ADE-PROJECT-27은 기존 Adapter를 유지한다. CLI가 명시한 옵션만 ProjectDesk.installBrowser로 전달하고 installChromium이 현재 Playwright의 CLI를 직접 실행한다. 기본값은 시스템 변경 없음이다. Linux 이외의 명시 요청은 실행 전 거부한다. 하위 명령이 실패하면 호출자가 원인을 확인하고 다시 시도한다. ADE는 시스템 패키지의 부분 설치를 취소하거나 관리자 권한을 임의로 얻지 않는다. 설치 어댑터 단위 시험에서 자식 프로세스를 대체한다.
- ADE-PROJECT-28은 QA 회귀 시험이 연 Playwright에 브라우저 위치만 넘긴다. 상위 실행기의 작업자 정보는 넘기지 않는다. QA-RUN-09의 결함 발생과 수정 결과로 확인한다.
- LOGIN-WINDOW-05는 CLI의 수동 로그인 결정에서만 화면 부재를 안내한다. 사용자가 볼 수 없는 창을 자동으로 생성하지 않는다. Linux에서는 X11 또는 XWayland 화면을 연결하고 같은 요청을 재시도한다. 요청과 세션은 기존 소유자가 보존한다. login.spec.ts에서 창 없이 보류와 재개를 확인한다.
- 의존 방향과 세션 소유권을 유지한다. 운영체제와 옵션 두 값으로 명령을 고를 수 있어 별도 팩토리는 두지 않는다.
