# 조사 결과: 기존 코드·실행 앱에서 명세를 뽑는 도구와 QA agent에 문서를 넣는 도구

표기: **[출처]**는 파일이나 페이지를 직접 읽은 내용, **[추론]**은 제 판단이다. 설치·실행·clone은 하지 않았고 저장소 파일도 바꾸지 않았다.

## 핵심 결론

1. **[추론] 읽은 도구 중 "소스를 못 보는 QA agent의 유일한 기대값 문서"를 목표로 한 것은 없었다.** 대부분 재구현, 온보딩, 변경 계획용이다. 가장 가까운 형식은 Momentic의 brief와 knowledge base다.
2. **[출처] 코드만 보고 쓴 명세는 버그를 요구사항으로 굳힌다.** AIUP skill은 그래서 산출물을 모두 `Draft`로 두고, 사람이 승인하기 전에는 테스트를 만들지 말라고 한다. arXiv 2410.21136(초록만 읽음, Java 저장소 24개)도 LLM 테스트 생성이 의도보다 실제 동작을 따라간다고 보고한다.
3. **[출처] 의도와 다른 코드를 다루는 방침이 도구마다 반대다.** Rosetta와 Allium distill은 "버그가 아닌 의도"를 쓰라고 하고, Allium weed의 update-spec 모드는 "현재 동작 그대로"를 쓴다. **[추론]** QA용은 둘 중 하나를 고르지 말고 관찰된 동작과 의심 표시를 나란히 남겨야 한다.

## (a) 도구 비교

| 도구                          | 확인한 절차와 산출물                                                                                                                                                    | 빌려올 점                                                                | QA용으로 부족한 점 [추론]                                                                | 라이선스                              | URL                                                                                                                                                                                                                                             |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- | ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| spec-miner                    | 범위→탐색→추적→EARS 작성→불확실 표시. `OBS-XXX-001` ID, 추정 인수 조건, 불확실 목록                                                                                     | 관찰과 추론 분리, 항목마다 코드 위치                                     | 단일 파일에 스택·구조 설명이 섞임. 화면 문구와 계정 정보 칸이 없음                       | MIT                                   | [SKILL](https://github.com/Jeffallan/claude-skills/blob/main/plugin/skills/spec-miner/SKILL.md), [템플릿](https://github.com/Jeffallan/claude-skills/blob/main/plugin/skills/spec-miner/references/specification-template.md)                   |
| Allium distill / weed         | 지도 작성→영역별 subagent(조각과 `file:line`만 반환)→상태·전이·시간 조건·행위자 추출→조립. weed는 양방향 비교 후 4종 분류(명세 버그, 코드 버그, 미래 설계, 의도된 차이) | 숨은 상태 기계 찾기, 미결 판단을 `open question`으로 남기기, 불일치 분류 | 전용 언어라 화면에서 바로 대조하기 어려움. 구현 세부를 버리다 정확한 문구도 잃을 수 있음 | MIT                                   | [distill](https://github.com/juxt/allium/blob/main/skills/distill/SKILL.md), [weed](https://github.com/juxt/allium/blob/main/skills/weed/SKILL.md)                                                                                              |
| AIUP reverse-engineer         | 행위자→유스케이스→명세→엔티티→교차 검증. 엔드포인트보다 유스케이스가 적어야 함. 검증 스크립트와 가중치 채점표 있음                                                      | 사용자 목표로 묶기, 분기를 대안 흐름으로 옮기기, **평가 기준 파일**      | 단계에서 HTTP·기술 용어를 금지. UI 위치와 정확한 메시지는 요구하지 않음                  | Apache-2.0                            | [SKILL](https://github.com/AI-Unified-Process/marketplace/blob/main/aiup-core/skills/reverse-engineer/SKILL.md), [criteria](https://github.com/AI-Unified-Process/marketplace/blob/main/evals/aiup-core/reverse-engineer-express/criteria.json) |
| shinpr reverse-engineer       | 범위 발견(라우트·테스트·export 목록 JSON)→단위별 생성→**별도 verifier**→검토→수정. match/drift/gap/conflict/unverified                                                  | 목록을 생성과 검증의 공통 완전성 기준으로 사용                           | 결과물이 PRD와 설계 문서                                                                 | MIT                                   | [recipe](https://github.com/shinpr/claude-code-workflows/blob/main/skills/recipe-reverse-engineer/SKILL.md), [verifier](https://github.com/shinpr/claude-code-workflows/blob/main/agents/code-verifier.md)                                      |
| doc-this                      | 역할별 agent 순차 실행. CONFIRMED와 GAP만 쓰고 **INFERRED는 폐지**. 모든 파일 읽기 장부, 증분 갱신                                                                      | 추측을 문장으로 쓰지 않고 질문으로 돌림                                  | 전체 파일 읽기는 비용이 큼. 앱 실행은 선택 사항                                          | MIT(레지스트리 표기)                  | [Tessl 사본](https://tessl.io/registry/wagneripjr/doc-this/files/skills/doc-this/SKILL.md)                                                                                                                                                      |
| sdd-reverse-engineer          | 10단계. 테스트를 따로 분석해 전제·경계값 추출. `[INFERRED]`, `[IMPLICIT-RULE]`, 죽은 코드 분류                                                                          | 테스트를 독립 근거로 쓰기, 발견 사항 분리                                | 산출물이 많고 개발 문서 중심                                                             | MIT                                   | [SKILL](https://github.com/noelserdna/claude-plugin-sdd/blob/master/skills/reverse-engineer/SKILL.md)                                                                                                                                           |
| Rosetta / ianphil reverse     | "다시 만들어도 요구사항인가" 등의 필터 / "블랙박스 테스터가 확인할 수 있는가" 최종 질문                                                                                 | 구현 설명을 관찰 가능한 약속으로 바꾸기                                  | 버그를 의도로 고쳐 쓰면 QA가 원인을 알 수 없음                                           | Apache-2.0 / **없음**(문구 복사 금지) | [Rosetta](https://github.com/griddynamics/rosetta/blob/main/instructions/r3/core/skills/reverse-engineering/SKILL.md), [rubric](https://github.com/ianphil/reverse/blob/main/references/rubric.md)                                              |
| OpenSpec                      | `specs/`는 현재 사실, 변경은 ADDED/MODIFIED/REMOVED로 쓰고 archive 때 병합. 기존 앱 일괄 명세는 **권하지 않음**                                                         | 변경 단위 갱신, "코드를 못 본 테스터가 판정할 수 있는가" 기준            | 바꾸지 않은 기능은 비어 있어 전체 QA에 부족                                              | MIT                                   | [기존 프로젝트](https://github.com/Fission-AI/OpenSpec/blob/main/docs/existing-projects.md), [작성법](https://github.com/Fission-AI/OpenSpec/blob/main/docs/writing-specs.md)                                                                   |
| Spec Kit converge             | spec/plan/tasks를 의도로 보고 코드의 missing/partial/contradicts/unrequested를 찾아 tasks에 추가                                                                        | 체크 표시를 증거로 보지 않음                                             | 명세가 먼저 있어야 함                                                                    | MIT                                   | [converge](https://github.com/github/spec-kit/blob/main/templates/commands/converge.md)                                                                                                                                                         |
| BMAD document-project         | v6.3.0: 3단계 깊이, 즉시 기록, 상태 파일로 재개. 이후 `bmad-project-context`로 **대체**되어 개요·구조 문서를 만들지 않음                                                | 배치 처리와 재개                                                         | 구조 중심. 후속판은 요약 문서가 낡는다고 설명                                            | MIT + 상표 고지                       | [v6.3.0](https://github.com/bmad-code-org/BMAD-METHOD/tree/v6.3.0/src/bmm-skills/1-analysis/bmad-document-project), [이유](https://github.com/bmad-code-org/BMAD-METHOD/blob/main/docs/existing-codebases/theory-of-project-context.md)         |
| cc-sdd steering               | bootstrap/sync, 양방향 drift 보고, 사용자 수정 보존                                                                                                                     | 추가 위주의 동기화                                                       | 목록이 아니라 패턴만 기록                                                                | MIT                                   | [SKILL](https://github.com/gotalab/cc-sdd/blob/main/tools/cc-sdd/templates/agents/claude-code-skills/skills/kiro-steering/SKILL.md)                                                                                                             |
| deepwiki-open                 | 페이지별 관련 파일 최소 5개, 주요 정보마다 파일·줄 인용                                                                                                                 | 인용 강제                                                                | 아키텍처 위키이고 기대 결과가 없음                                                       | MIT                                   | [prompts.py](https://github.com/AsyncFuncAI/deepwiki-open/blob/main/api/services/wiki/prompts.py)                                                                                                                                               |
| Thoughtworks 두 사례          | ① UI·DB 변경·서버·바이너리를 교차 확인, 사실마다 출처 ② Playwright MCP로 화면 탐색, DB 트리거 기록, 여러 번 실행 후 병합                                                | 독립 근거 2개 이상, 반복 탐색, 명세로 다시 만들어 모호함 찾기            | 공개 템플릿이 없고 전문가 확인에 의존                                                    | 글                                    | [Fowler](https://martinfowler.com/articles/black-box-to-blueprint.html), [Odoo 실험](https://www.thoughtworks.com/en-us/insights/blog/generative-ai/blackbox-reverse-engineering-ai-rebuild-application-without-accessing-code)                 |
| AWS business-rules-extraction | 정적 분석만 수행. 도메인별 features/rules/workflows/validations. 모든 테이블에 소유 도메인이 없으면 불완전 처리. 없는 것도 명시                                         | 완료 게이트, 부재 명시                                                   | 실행 확인 없음                                                                           | 관리형 서비스                         | [글](https://builder.aws.com/content/2vEaYVaduC3SITtlSshtVtHsy9n/from-monolith-to-spec-auto-extracting-business-rules-with-aws-transform-custom)                                                                                                |
| Playwright planner            | 앱 탐색→`specs/*.md`(개요, seed, 번호 단계, Expected Results). PRD는 선택 입력                                                                                          | 시작 상태와 구체적 결과 문장                                             | 기대값의 출처가 현재 앱                                                                  | Apache-2.0                            | [planner](https://github.com/microsoft/playwright/blob/main/packages/playwright/src/agents/playwright-test-planner.agent.md), [문서](https://github.com/microsoft/playwright/blob/main/docs/src/test-agents-js.md)                              |
| Momentic                      | brief: 대상·범위·기대 동작(**버그처럼 보이는 정상 동작 포함**)·계정·데이터·금지 행동. knowledge: 용어/규칙/흐름(의도·단계·성공 상태)                                    | QA 입력 칸 구성, 짧고 하나만 묻는 단언, toast 대신 남는 결과 확인        | 만드는 절차가 아니라 받는 형식                                                           | 상용                                  | [brief](https://momentic.ai/docs/mo/brief.md), [knowledge](https://momentic.ai/docs/ai/knowledge-base.md), [단언](https://momentic.ai/docs/core-concepts/writing-assertions.md)                                                                 |
| 0xherve qa-skill              | BRD를 정답으로 두고 앱과 다르면 표시. 제품 문서는 낡을 수 있어 하위 근거                                                                                                | 근거 우선순위, 앱 동작을 조용히 채택하지 않기                            | BRD가 없으면 사람에게 물음                                                               | MIT                                   | [형식](https://github.com/0xherve/qa-skill/blob/main/skills/qa/references/requirements-format.md)                                                                                                                                               |
| qa-skills                     | 판정 기준은 agent 밖에 두고, 성공 조건과 금지 상태를 함께 씀                                                                                                            | 부정 조건 쓰기                                                           | 명세 작성은 다루지 않음                                                                  | MIT                                   | [SKILL](https://github.com/petrkindlmann/qa-skills/blob/main/skills/agentic-browser-testing/SKILL.md)                                                                                                                                           |

**사실 추출 도구 [출처: 문서만 확인]**

- `react-router routes --json`: 라우트 목록([문서](https://github.com/remix-run/react-router/blob/main/docs/api/other-api/dev.md), framework 모드).
- `ast-grep --json=stream`: 패턴 일치 결과([문서](https://ast-grep.github.io/guide/tools/json.html), MIT).
- `knip --reporter json`: 쓰지 않는 코드 후보([문서](https://github.com/webpro-nl/knip/blob/main/packages/docs/src/content/docs/features/reporters.md), ISC).
- `dependency-cruiser --affected`: 특정 revision 이후 바뀐 모듈과 그 의존자([문서](https://github.com/sverweij/dependency-cruiser/blob/main/doc/cli.md), MIT).
- [CodeConcise 글](https://martinfowler.com/articles/legacy-modernization-gen-ai.html)은 미사용 코드 탐지에는 GenAI보다 기존 정적·동적 분석이 낫다고 본다.

## (b) 반복되는 패턴

**효과가 있어 보이는 것** (여러 도구에 나온다는 뜻이며, 효과 수치는 없다)

- 목록을 먼저 만들고 빠진 항목을 기계적으로 센다(shinpr, AWS, doc-this).
- 영역별로 나눠 읽고 조각과 근거만 돌려준다(Allium, BMAD).
- 작성자와 검증자를 분리한다(shinpr).
- 확신이 없으면 문장이 아니라 질문으로 남긴다(Allium, doc-this).
- 전체 재작성보다 변경분만 갱신한다(OpenSpec, doc-this, cc-sdd).
- **[추론]** 코드 근거는 QA 본문에서 떼어 별도 파일에 둔다. 독자가 소스를 못 보고, 본문에 섞이면 읽는 양만 늘어난다.

**실패 유형**

- 버그가 정답으로 기록된다(AIUP).
- 첫 탐색이 정상 경로만 담는다(Thoughtworks Odoo).
- 큰 묶음 분석은 그럴듯한 오류를 만들고, 하나씩 분석하면 연결이 끊긴다. 가설을 미리 주면 결과가 그쪽으로 기운다(Fowler).
- 엔드포인트를 그대로 옮겨 얕은 명세가 늘어난다(AIUP).
- 아무도 갱신하지 않는 일괄 명세가 낡는다(OpenSpec).
- **[추론]** 추상화가 지나치면 한도, 문구, 권한 차이처럼 QA가 판정에 쓰는 값이 사라진다.

## (c) 비교 실험용 전략 5개 (모두 [추론])

| 전략                  | 조합                                                                                                                                      | 이길 이유                                     | 질 조건                                                      |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- | ------------------------------------------------------------ |
| **A. 목록 우선**      | 라우트·폼·권한·상태·오류 문구를 도구로 추출 → 항목마다 명세 ID → 누락 0 게이트 (shinpr + AWS + ast-grep)                                  | 숨은 화면과 드문 오류의 누락이 가장 적음      | 기능 간 흐름이 약하고 문서가 길어짐. 동적 라우트에 약함      |
| **B. 실행 관찰 우선** | 역할별 브라우저 탐색을 여러 번 → 병합 → 코드로 빈 곳만 보충 (Thoughtworks + Playwright planner)                                           | 문구·위치·결과가 QA가 볼 화면과 같음          | 현재 버그를 정답으로 적기 쉬움. 만료·동시성·드문 권한을 놓침 |
| **C. 근거 대조**      | 코드·테스트·기존 문서/이력·실행 화면을 서로 모른 채 조사 → 일치/충돌/단독 근거 분류 → 독립 검증 (Fowler + code-verifier + weed)           | 심어 둔 버그를 정답으로 적을 확률이 가장 낮음 | 비용이 가장 큼. 근거가 코드뿐이면 장점이 사라짐              |
| **D. 규칙·상태 모델** | 엔티티 상태, 전이, 권한표, 결정표, 불변식을 뽑고 관찰 가능한 문장으로 변환 (Allium + AIUP)                                                | 금지된 전이, 경계값, 화면 간 일관성에 강함    | 단순 CRUD와 표시 중심 앱에서는 과함. UI 세부가 빠짐          |
| **E. 독자 역산**      | Momentic brief 칸으로 초안 → **소스를 못 보는 새 agent**가 명세만으로 판정 → 막힌 질문을 되돌려 수정 (Momentic + "다시 만들어 보기" 검증) | 짧고 판정 가능하며 오탐이 적음                | 독자가 존재를 모르는 기능의 누락은 드러나지 않음             |

**실험 설계 제안 [추론]**

- 변경분 갱신은 별도 전략으로 두지 말고 다섯 개 모두에 같은 과제로 준다.
- 버그를 심은 앱에서 (1) 명세가 버그를 정답으로 적은 비율, (2) 그 명세를 받은 QA agent의 검출률과 오탐률, (3) 기능 목록 누락률, (4) 토큰을 잰다. 문서 모양만 채점하면 A와 D가 유리해진다.
- 우승안은 A의 목록 게이트와 E의 독자 시험을 합친 형태일 가능성이 크다고 예상하지만, 확인된 사실은 아니다.

## (d) 확인하지 못한 것

- **StackShift**: `jschulte/stackshift`가 404다. 목록 사이트의 일부만 보았고, 산출 문서 수도 9개와 11개로 엇갈린다.
- **doc-this**: 원 저장소가 404여서 Tessl 사본의 요약만 보았다. 라이선스도 원본에서 확인하지 못했다.
- **Magnitude**: 현재 README는 로컬 모델 추론 엔진을 설명한다. 예전 테스트 도구 문서는 찾지 않았다.
- **Midscene**: 단언 작성 지침 페이지를 찾지 못했다(시도한 주소 404). 문서 색인에서 YAML과 Gherkin 지원만 확인했다.
- **Meticulous**(접속 오류), **QA Wolf**, **browser-use 기반 QA**: 확인하지 못했다.
- **Tessl의 코드→명세**(문서 404), **Kiro steering**: 검색 요약만 보았다.
- **Azure Legacy-Modernization-Agents**: README 일부만 읽었고 추출 프롬프트와 라이선스는 보지 못했다.
- **shinpr recipe**는 앞부분만 읽었다. 웹 글(Fowler, Thoughtworks, AWS)은 요약 도구를 거쳐 읽어 원문과 세부가 다를 수 있다.
- 어떤 도구도 "이 방식이 QA 버그 검출을 높인다"는 측정치를 제시한 것을 보지 못했다. (c)의 우열은 모두 실험할 가설이다.
