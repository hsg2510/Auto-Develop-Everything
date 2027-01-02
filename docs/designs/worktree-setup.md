# 새 worktree 준비 인터페이스 설계

- 관련 명세 [WORKTREE-SETUP](../specs/worktree-setup.md)
- 설계 수준과 선택 이유 — 변경. Paseo가 부르는 준비 명령이 바뀐다. ADE의 CLI와 SDK 계약은 그대로다.
- 구현 진입 판정 — **진입 가능**

## 호출 계약

| 인수 조건 ID           | 호출자 → 책임 모듈 | 공개 진입점                      | 검증 방법                          |
| ---------------------- | ------------------ | -------------------------------- | ---------------------------------- |
| WORKTREE-SETUP-01      | Paseo → 스크립트   | `paseo.json`의 `worktree.setup`  | 파일 내용을 비교하는 단위 테스트   |
| WORKTREE-SETUP-02 – 08 | Paseo → 스크립트   | `bash scripts/setup-worktree.sh` | 도구 대역으로 실행하는 단위 테스트 |

- 입력 — 인자는 없다. `PATH`, `HOME`, `NVM_DIR`, `PNPM_HOME`, `XDG_DATA_HOME`, `HOMEBREW_PREFIX`, `TMPDIR`를 읽는다. 표준 입력은 읽지 않는다.
- 결과 — 성공하면 0, 도구가 없으면 1, 단계가 실패하면 그 명령의 종료 코드다. 실패 이유는 stderr에 적는다.
- 상태 — 바꾼 환경 변수는 이 실행에만 적용된다. 실패하면 앞 단계가 만든 `node_modules`와 브라우저는 남으며, 원인을 고친 뒤 다시 실행하면 된다.

## 결정과 이유

- **`nvm.sh`를 불러오지 않는다.** nvm의 `versions/node/v<버전>/bin`을 직접 찾는다. 비대화형 쉘의 설정과 부딪치지 않고, `nvm.sh`가 다른 곳에 있는 Homebrew nvm도 쓸 수 있다. 대신 `.nvmrc`에는 `lts/*` 같은 별칭이 아니라 숫자 버전을 적어야 한다.
- **PATH 밖의 pnpm은 임시 폴더의 실행 파일로 연결한다.** `pnpm build`가 안에서 `pnpm`을 다시 부르므로 `corepack pnpm build`만으로는 부족하다. `corepack enable`은 Node.js 설치 폴더를 바꾸므로 쓰지 않는다.
- **버전은 한 곳에서만 정한다.** 스크립트에 버전을 적지 않고 `package.json`과 `.nvmrc`에서 읽는다.
- **GoF 패턴은 적용하지 않는다.** 후보 폴더를 차례로 확인하는 일뿐이라 객체로 나눌 경계가 없다.

## 영향 범위

- 기존 Mac의 worktree 생성은 같은 네 단계를 같은 순서로 실행한다. 지금까지는 항상 nvm의 버전을 썼고, 이제는 PATH의 Node.js가 지원 버전이면 그것을 쓴다.
- 화면과 제품 코드는 바뀌지 않으므로 E2E와 브라우저 QA 지원 코드는 필요 없다.
- 새 테스트는 기존 `scripts/**/*.ts`의 타입 검사, 린트와 Vitest 수집 범위에 들어간다. 쉘 스크립트를 검사하는 도구는 저장소에 없다.
- 도구 대역은 실제 설치, 빌드, 네트워크를 확인하지 않는다. macOS와 Ubuntu에서 스크립트를 한 번씩 실행해 확인한다.
