---
name: npm-release
description: 'ADE(auto-develop-everything) 패키지를 사내 npm registry에 게시한다. 버전 선택 → 깨끗한 worktree에서 후보 준비 → dry-run → 사람의 승인 → 게시와 재조회 순서, 사람이 결정할 지점, 로그인 만료 대응을 다룬다. "npm 배포", "ADE 배포", "사내 registry에 올려줘", "npm publish" 요청에 사용한다.'
---

# npm-release

`auto-develop-everything` 패키지 하나를 사내 registry에 게시한다. 무엇을 검사하는지는 [명세](../../../docs/specs/npm-release.md)에 있다. 이 문서는 **순서, 사람이 결정할 지점, 막히는 곳**만 다룬다.

| 용도 | 주소                                                                   | 로그인    |
| ---- | ---------------------------------------------------------------------- | --------- |
| 읽기 | `https://artifactory.navercorp.com/artifactory/api/npm/npm-naver/` (R) | 필요 없음 |
| 게시 | `https://artifactory.navercorp.com/artifactory/api/npm/npm-local/` (W) | 필요함    |

공개 npm에는 게시하지 않는다. `npm publish`를 직접 실행하지 않는다. `--registry`를 붙이면 패키지의 `publishConfig`보다 우선해 다른 곳에 올라갈 수 있다.

## 사람이 하는 일

대신 결정하거나 실행하지 않는다.

1. **버전 선택** — 마지막 게시 이후의 변경 요약과 추천을 보여 주고 고르게 한다.
2. **게시 승인** — dry-run의 버전과 integrity를 보여 준 뒤 받는다. 이전 버전의 승인이나 “배포 준비해 줘”를 게시 승인으로 보지 않는다. 게시한 버전은 되돌리거나 덮어쓸 수 없다.
3. **로그인** — 비밀번호는 사용자가 브라우저에 입력한다. `.npmrc`와 토큰을 읽거나 출력하지 않는다.
4. **커밋 반영과 Git 태그** — 버전 커밋을 어디에 합칠지, 태그를 만들지 정한다.

## 0. 점검

저장소 밖의 폴더에서 실행한다. 저장소 안에서는 pnpm 설정 때문에 경고가 섞인다.

```sh
R=https://artifactory.navercorp.com/artifactory/api/npm/npm-naver/
W=https://artifactory.navercorp.com/artifactory/api/npm/npm-local/
npm view auto-develop-everything versions dist-tags --json --registry=$R   # 처음 게시하기 전에는 E404
npm whoami --registry=$W                                                   # 실패하면 아래 ‘로그인’
```

## 1. 버전

고른 버전을 아래 파일에 함께 적는다. 어긋나면 `prepare`가 실패한다.

- `package.json`, `apps/cli/package.json`의 `version`
- `apps/cli/index.ts`의 `.version()`
- `packages/adapters/runtime/ade.lock.json`의 `version` 두 곳
- 배포하는 스킬의 내용이 이전 버전과 다르면 [ade init 명세](../../../docs/specs/ade-init.md)의 자동 갱신 대상

`pnpm check`, `pnpm test`, `pnpm e2e`, `ade qa check`를 통과한 뒤 커밋한다.

## 2. 후보 준비

사용자의 작업 폴더를 정리하지 말고 새 worktree에서 실행한다. 커밋하지 않은 변경이나 미추적 파일이 있으면 거부한다.

```sh
git worktree add .claude/worktrees/release-<버전> <버전 커밋>
cd .claude/worktrees/release-<버전>
pnpm install --frozen-lockfile
pnpm release:npm:prepare
```

`artifacts/npm-release/auto-develop-everything-<버전>/`에 배포 파일과 `release-manifest.json`이 생긴다. 빈 프로젝트에 R로 설치하고 새 clone의 실행기까지 실행해 본 뒤에만 남긴다. 이미 있으면 덮어쓰지 않으므로 다시 만들려면 그 폴더를 확인하고 지운다.

## 3. dry-run

```sh
pnpm release:npm:publish
```

현재 커밋과 배포 파일을 manifest와 다시 비교하고, 로그인과 기존 버전을 확인한 뒤 `npm publish --dry-run`까지만 실행한다. 버전, integrity, dist-tag를 사용자에게 보여 주고 승인을 받는다.

## 4. 게시

사용자가 그 버전의 게시를 승인했을 때만 실행한다.

```sh
pnpm release:npm:publish --publish --approve <승인한 버전>
```

- 같은 버전에 같은 내용이 있으면 게시를 건너뛰고 확인만 한다. 내용이 다르면 거부하므로 새 버전이 필요하다.
- 게시한 뒤 R에서 integrity와 dist-tag를 확인한다. R에는 몇 초 늦게 보이므로 5초 간격으로 여섯 번까지 조회한다.
- 게시 응답을 받지 못했거나 R에서 확인하지 못하면 같은 명령을 다시 실행한다. 두 번 게시되지 않는다.

## 5. 마무리

버전, dist-tag, 확인한 integrity와 SHA-256, 남은 일(커밋 반영, 태그)을 알린다. 사용하는 프로젝트에는 아래 명령을 안내한다.

```sh
node .ade/ade.mjs project update --registry-version <버전>   # 0.7.0 이하로 고정한 프로젝트는 docs/consumer.md의 ‘버전 올리기’
```

## 로그인

사용자가 자기 터미널에서 실행한다. 토큰의 수명은 30일이고 갱신되지 않는다.

```sh
npm login --registry=https://artifactory.navercorp.com/artifactory/api/npm/npm-local/
```

- 출력된 링크를 여는 브라우저가 Artifactory에 로그인돼 있어야 한다. 아니면 `Token generation for user : anonymous is prohibited`가 나온다.
- 익명으로도 화면은 보인다. 오른쪽 위에 `Log in`이 있으면 `https://artifactory.navercorp.com/ui/login`에서 먼저 로그인한다.
