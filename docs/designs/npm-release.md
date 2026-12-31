# 사내 npm registry 게시 인터페이스 설계

- 관련 명세 [ADE-RELEASE](../specs/npm-release.md), [ADE-PACK](../specs/package.md)
- 설계 수준과 선택 이유 — 전체. 외부 registry에 되돌릴 수 없는 쓰기를 하는 새 흐름이다.
- 구현 진입 판정 — **진입 가능**

## 전체 흐름

```text
prepare: checkout 확인 → 빌드 → pack → 내용 검사 → 격리 설치 → checkout 재확인 → 후보 폴더 rename
publish: manifest → checkout → 해시 → 내용 검사 → 격리 설치 → whoami → 기존 버전 조회 → dry-run
         └ --publish --approve <버전>: checkout·해시 재확인 → 게시 → 읽기 registry 재조회
```

Rozi의 `npm-release` 절차에서 검증 순서와 사람이 결정할 지점을 가져왔다. ADE는 패키지가 하나이므로 fork, candidate 승격, Golden 단계는 두지 않는다.

## 인수 조건과 호출 계약

| 인수 조건 ID   | 호출자 → 책임 모듈               | 공개 진입점과 타입 선언 위치       | 검증 방법                               |
| -------------- | -------------------------------- | ---------------------------------- | --------------------------------------- |
| ADE-RELEASE-01 | 명령 → `prepare.ts`              | `prepareRelease`                   | 임시 Git 저장소와 명령 대역             |
| ADE-RELEASE-02 | prepare, publish → `consumer.ts` | `verifyConsumer`                   | 실제 npm과 의존성 없는 배포 파일        |
| ADE-RELEASE-03 | publish → `candidate.ts`         | `readCandidate`, `verifyCandidate` | 임시 Git 저장소, npm 호출이 없는지 확인 |
| ADE-RELEASE-04 | 명령 → `publish.ts`              | `parseArguments`, `publishRelease` | npm 대역의 호출 기록                    |
| 05, 06         | publish → `registry.ts`          | `publishedIntegrity`, `readBack`   | npm 대역의 응답 순서                    |
| ADE-RELEASE-07 | 명령 → npm                       | `scripts/npm-release/publish.ts`   | 실제 npm과 TLS로 흉내 낸 registry       |
| ADE-PACK-06    | `pack.ts`                        | `publishConfig`                    | 실제 배포 파일                          |

- 입력과 전제 — 명령 인자, manifest, npm의 출력은 외부 입력이다. 각각 `parseArguments`, `candidate.ts`, `registry.ts`에서 검증한다.
- 상태 소유자와 불변식 — 후보 폴더는 `prepareRelease`만 만들고 고치지 않는다. registry는 `publishRelease`만 바꾸며, 승인한 버전과 검증한 바이트만 보낸다. 게시할 파일은 해시를 확인한 메모리의 바이트를 새 폴더에 쓴 사본이다.

| 실패 조건                   | 호출자가 받는 결과        | 실패 후 남는 상태 | 처리 주체와 복구 방법                          |
| --------------------------- | ------------------------- | ----------------- | ---------------------------------------------- |
| checkout·해시·내용이 다름   | 다른 항목                 | registry 유지     | 사용자가 확인하고 다시 prepare                 |
| 로그인 안 됨                | 로그인 명령               | registry 유지     | 사용자가 브라우저에서 로그인                   |
| 다른 내용의 같은 버전       | 두 integrity              | registry 유지     | 사용자가 새 버전을 고른다                      |
| 게시 응답을 받지 못함       | 게시 여부를 모른다는 안내 | 게시됐을 수 있음  | 같은 명령을 다시 실행하면 건너뛰거나 이어 간다 |
| 읽기 registry에 보이지 않음 | 확인하지 못했다는 안내    | 게시됨            | 같은 명령을 다시 실행한다                      |

### npm 호출의 목적지 제한

npm은 사용자의 `scope` 설정과 서버의 리다이렉트를 따라 `--registry`와 다른 곳으로 갈 수 있고, 307·308에서는 배포 파일까지 다시 보낸다. 게시와 조회에 쓰는 npm 프로세스마다 `guard.mjs`를 먼저 불러와 정한 registry 주소 밖의 요청을 거부한다. 호출마다 빈 cache를 써서 이전 응답이 확인 결과를 대신하지 않게 한다.

## GoF 디자인 패턴 결정

- 미적용 — 순서가 고정된 절차 두 개이고 교체할 구현이 없다. 외부 명령은 함수 하나(`Run`)로 받아 테스트에서 바꾼다. Command나 Template Method를 넣으면 두 절차의 다른 순서를 읽기 어려워진다.
- 검증 시나리오 — 같은 절차를 명령 대역과 실제 npm으로 각각 실행한다.

## 의존 관계와 영향 범위

- 의존 방향과 이유 — 배포 패키지 밖의 저장소 도구라 `scripts/`에 둔다. `packages/`와 `apps/`는 이 코드를 가져오지 않는다. registry 주소는 `scripts/npm-release/registries.json`에 있고, 한 파일로 복사되는 실행기의 상수와 같은지 테스트로 확인한다.
- 호환성 — `pnpm pack:ade`의 인자와 출력은 그대로다. 배포 파일에서 `private`이 빠지고 `publishConfig`가 생긴다. `npm publish`에 `--registry`를 직접 붙이면 `publishConfig`보다 우선하므로 게시에는 스크립트만 쓴다.
- 병렬 개발 — 한 명이 구현한다.

## 구현 진입 전 검증 기록

| 검증 항목                  | 근거                                                  |
| -------------------------- | ----------------------------------------------------- |
| 인수 조건과 검증 방법      | 7개 조건과 ADE-PACK-06을 위 표에 연결했다             |
| GoF 패턴 결정              | 고정된 절차라 적용하지 않는 이유를 적었다             |
| 상태 소유권과 불변식       | 후보 폴더와 registry의 쓰기 주체를 하나로 정했다      |
| 입력·결과·실패 처리        | 위 실패 표                                            |
| 의존 방향과 외부 작업 대체 | `Run` 함수와 프록시 대역                              |
| 호출자 영향과 작업 경계    | `pack.ts`를 쓰는 `pack:ade`, 패키지 테스트를 확인했다 |
| 계약 선언 검사             | `scripts/npm-release/*.ts`를 `pnpm typecheck`로 확인  |

- 미결정 사항과 해결 방법 — 명세의 ‘결정되지 않은 것’에 적었다.
