# 기능명세 이론·표준 조사

표기: **[출처]** = 직접 연 페이지나 PDF에서 확인. **[2차]** = 원문이 아닌 2차 자료나 검색 요약. **[추론]** = 제 판단. "설계 지침" 열은 모두 추론입니다.

## (a) 이론·방법 비교

| 이론/방법 | 핵심 주장 | 설계 지침 [추론] | 한계 | URL |
|---|---|---|---|---|
| ISO/IEC/IEEE 29148:2018 | [출처: 미리보기] 5.2.5 개별 요구사항 특성, 5.2.6 집합 특성, 5.2.8 속성을 따로 둠. "조건"은 요구사항이 적용되는 상황을 나타내는, 측정 가능한 속성. [2차: ImReq 논문] 개별 특성 9개 중 6개(명확·단일·완전·검증 가능·적절·형식 준수)는 문장만으로 평가 가능. 정확·실현 가능·필요는 외부 정보 필요 | 한 항목에 동작 하나. 관찰할 합격 조건 필수. 문장 검사와 사실 검사를 분리 | 본문 유료. 개발 전 요구사항 중심 | [미리보기](https://cdn.standards.iteh.ai/samples/72089/62bb2ea1ef8b4f33a80d984f826267c1/ISO-IEC-IEEE-29148-2018.pdf) · [ImReq](https://arxiv.org/pdf/2611.36969) |
| ISO/IEC/IEEE 29119-4:2021 | [출처: 미리보기] 테스트 모델 작성 → 커버리지 항목 식별 → 테스트 케이스 도출. 요구 문장, 상태도, 유스케이스, 결정표가 모두 테스트 모델의 예 | 명세의 각 표를 바로 테스트 모델로 쓰게 하고 행마다 ID 부여 | 기법별 본문은 미확인 | [미리보기](https://cdn.standards.iteh.ai/samples/79430/6c93dfe4a05b46a8895e04dfd74ddd24/ISO-IEC-IEEE-29119-4-2021.pdf) |
| ISTQB CTFL 4.0.1 | [출처] 테스트 분석은 test basis 자체의 결함과 testability도 평가. basis에 측정 가능한 커버리지 기준이 있으면 추적성이 유용. 상태표는 빈 칸으로 무효 전이를 드러냄 | 명세에 커버리지 분모를 넣음. 상태도보다 상태표 우선 | 문서 작성법은 아님 | [PDF](https://www.istqb.org/wp-content/uploads/2024/11/ISTQB_CTFL_Syllabus_v4.0.1.pdf) |
| Oracle 문제 조사(Barr 외) | [출처] 명세 오라클의 난점은 명세 부재, 추상화로 인한 부정확성, 추상 결과와 실제 출력의 대응. 회귀 테스트는 이전 버전이 옳다는 암묵적 가정에 기댐. 암묵 오라클은 도메인 지식도 명세도 불필요 | 기대값을 화면에서 볼 수 있는 표현으로 적음. 크래시 같은 공통 오라클은 한 번만 적음 | 2015년까지의 문헌 | [PDF](https://web.eecs.umich.edu/~weimerw/2018-481/readings/testoracles.pdf) |
| ISO 25010 기능 적합성 | [2차] 완전성·정확성·적절성으로 구성 | 누락, 오답, 목적 미달을 구분해 판정 | 품질 분류일 뿐 표기법이 아님 | [Sonar](https://www.sonarsource.com/resources/library/iso-iec-25010-explained/) |
| EARS | [출처] 상시/While/When/Where/If-Then과 복합형. 절 순서 고정. 전제 0개 이상, 트리거 0~1개, 응답 1개 이상 | 규칙 문장의 기본형. If-Then으로 오류 동작을 강제 | 장점은 저자 사이트의 주장. 조합이 많으면 장황함 | [Mavin](https://alistairmavin.com/ears/) |
| 유스케이스(OpenUP 지침) | [출처] 최소 보장은 어떻게 끝나든 참, 성공 보장은 성공 시 참. 대안 흐름에는 삽입 지점, 조건, 복귀 또는 종료를 적음. 사후 상태는 사용자가 관찰할 수 있어야 함 | 실패 후 "바뀌지 않아야 할 것"을 적음 | 규칙 조합 표현에 약함 | [OpenUP](https://people.computing.clemson.edu/~johnmc/courses/Publish/openup/guidances/guidelines/detail_ucs_and_scenarios_6BC56BB7.html) |
| Specification by Example | [출처: Fowler] 예시는 몇 지점만 비추므로 독자가 일반화를 추론해야 하고, 유일한 기법이 될 수 없음 | 규칙이 정본, 예시는 경계를 확인하는 보조 | 예시만 있으면 QA가 규칙을 지어낼 수 있음 | [Fowler](https://martinfowler.com/bliki/SpecificationByExample.html) |
| Gherkin 작성 지침 | [출처] 선언형이 living documentation으로 읽기 좋고, 명령형은 UI 구조에 묶여 유지비가 큼 | 의도와 결과로 쓰고, 화면 진입점과 라벨은 별도 표에 둠 | 전체를 Gherkin으로 쓰면 길고 중복됨 | [Cucumber](https://cucumber.io/docs/bdd/better-gherkin/) |
| Example Mapping | [출처] 규칙, 예시, 질문을 분리. 답할 수 없는 것은 질문으로 남김 | "미확인" 칸을 정식 항목으로 둠 | 원래 대화 기법 | [Cucumber](https://cucumber.io/blog/bdd/example-mapping-introduction/) |
| 결정표/DMN | [출처] Unique는 최대 한 규칙만 발동. 완전하다는 선언이 실제 완전성을 보장하지 않아 겹침과 누락을 따로 검사. First는 이해할 때 실수하기 쉬움 | 조건 2개 이상이 결합하면 결정표. Unique 기본, 누락·겹침 검사 | 조건 증가 시 조합 폭발 | [논문](https://arxiv.org/pdf/1603.07466) · [Camunda](https://docs.camunda.io/docs/components/best-practices/modeling/choosing-the-dmn-hit-policy/) |
| CRUD/Data Cycle Test | [출처] 기능 간 통합 결함이 목표. 엔터티를 생성부터 삭제까지 통과시키고 모든 C/R/U/D와 무결성 규칙의 위반·준수를 확인 | 엔터티마다 "어디서 바꾸면 어디에 보이는가"를 기록 | 개별 기능 내부 결함은 대상 아님 | [TMap](https://www.tmap.net/node/113) |
| 권한 매트릭스 | [출처: OWASP] 기능 × 역할, 필요하면 데이터 차원 추가. 테스트의 직접 입력으로 사용 | 허용뿐 아니라 거부 시 보이는 결과도 적음. 본인/타인 데이터 구분 | 예시는 HTTP 코드 기준이라 화면 결과로 변환 필요 | [OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Testing_Automation_Cheat_Sheet.html) |
| 국내 기능·화면 정의서 | [출처] 기능정의서: 분류, 기능 ID, 화면 ID(선택), 목적, 요약, 세부 정책. 화면정의서: 이력, 메뉴 구조도, 경로·이름, 화면 ID, 레이아웃, 설명. 연 기능정의서 자료 2건에 권한 전용 항목은 없음 | 기능 ID ↔ 화면 ID 연결을 차용하고 권한, 예외, 상태를 보강 | 실무 블로그이며 표준이 아님 | [이랜서](https://www.elancer.co.kr/blog/detail/299) · [화면정의서](https://brunch.co.kr/@planbasic/26) · [Edraw](https://www.edrawsoft.com/kr/diagram-tutorial/functional-specification-guide.html) |
| Characterization test | [출처: Feathers] 실제 동작을 기록하는 것이지 정답 검증이 아님. 이상한 결과가 버그인지는 맥락에 달려 추가 조사 필요 | "관찰된 동작"과 "의도된 동작"을 다른 등급으로 표시 | 현재 버그도 그대로 고정됨 | [Feathers](https://michaelfeathers.silvrback.com/characterization-testing) |
| 레거시 요구사항 복구(REVERE) | [출처] "요구가 무엇이었나"와 "무엇이 동기였나"를 모두 물어야 함. 복구 결과는 완전하거나 정확할 수 없음 | 의도의 근거가 없으면 없다고 적음 | 1999년 예비 결과 | [PDF](https://ucrel.lancs.ac.uk/people/paul/publications/rgs99_refsq.pdf) |
| 코드→업무 규칙 역공학 | [출처] 규칙마다 출처, 뒷받침 테스트, 신뢰도, 가정을 기록. 충돌은 테스트 > 규칙 > 여정 순으로 해소. 실행 시점에만 정해지는 동작은 과소 반영되고, 커버리지 지표는 완전성을 증명하지 않음 | 출처 필드 채택, 충돌은 숨기지 않음 | 단일 기업 사례, 비용 절감 수치는 모델 추정 | [arXiv](https://arxiv.org/pdf/2609.22719) |
| 오라클의 실제/기대 동작 | [출처: 초록] Java 저장소 24개 실험에서 LLM 기반 테스트 생성은 주로 실제 동작을 포착해 버그 탐지가 어려움 | 코드만 읽고 기대값을 확정하지 않음 | 단위 테스트 대상 | [arXiv](https://arxiv.org/abs/2410.21136) |
| 문서 노후화 | [출처: 초록] GitHub 프로젝트 3,000여 개 중 대부분이 한 번 이상 삭제된 코드 요소를 문서에 남김 | 기준 커밋 기록, 변경 시 해당 항목만 재검토 | 코드 이름 참조만 측정 | [arXiv](https://arxiv.org/abs/2212.01479) |

## (b) 가장 가치 있는 규칙(순위는 제 판단)

1. **의도와 현재 동작을 분리한다.** 항목마다 근거 등급을 둔다(예: 의도 확인 / 코드에서만 관찰 / 추정). 의도와 코드가 다르면 기대값은 의도로 적고 차이를 "의심 결함"으로 남긴다. 이유: 코드만 옮기면 버그가 정답이 된다. (Feathers, 2410.21136, Barr의 회귀 가정)
2. **기대 결과는 화면에서 관찰할 수 있게 쓴다.** 문구, 이동 위치, 목록 변화, 새로고침 뒤 유지 여부를 적는다. 독자는 소스를 볼 수 없다. (Barr, OpenUP)
3. **일반 규칙을 먼저, 경계 예시를 뒤에 둔다.** (Fowler)
4. **실패와 금지를 성공만큼 명시한다.** If-Then, 최소 보장, 무효 전이, 권한 거부를 포함한다. 상태표의 빈 칸은 "불가"인지 "미조사"인지 구분한다. (EARS, OpenUP, ISTQB, OWASP)
5. **시스템 수준의 표를 별도 층으로 둔다.** 기능×역할, 엔터티×CRUD, 상태표, 화면 지도를 둔다. 기능별 문서만으로는 기능 간 결함의 기대값이 빠진다. (TMap, OWASP)
6. **안정적인 ID와 셀 수 있는 커버리지 항목을 준다.** QA가 무엇을 확인했고 남겼는지 계산할 수 있다. (ISTQB, 29119-4)
7. **모르는 것과 범위 밖을 적는다.** QA가 추측으로 버그를 보고하는 일을 줄인다. (Example Mapping, REVERE)
8. **출처와 기준 버전을 기록하되 본문과 분리한다.** 코드 경로는 유지보수자용 부록에 두어 QA가 구현에 끌려가지 않게 한다. (2609.22719, 2212.01479)

## (c) 조합 [추론]

**잘 맞음**
- EARS(단일 규칙) + 결정표(조건 조합) + 상태표(수명 주기) + 경계 예시
- 유스케이스(여정) + CRUD(여정 사이의 데이터 영향) + 권한 매트릭스
- 화면 지도(탐색 진입점) + 선언형 규칙(판정 기준): UI가 바뀌어도 규칙은 유지
- 근거 등급 + 질문 목록 + 추적표

**충돌하거나 중복됨**
- 같은 규칙을 EARS와 Gherkin으로 모두 쓰면 중복되고 서로 어긋난다. 규칙은 EARS, 대표 예시만 Given/When/Then으로 쓴다.
- characterization 방식과 의도 기반 명세는 정답의 기준이 다르다. 등급 표시 없이 섞지 않는다.
- 유스케이스 대안 흐름과 결정표가 같은 분기를 중복할 수 있다. 흐름에서는 결정표 ID만 참조한다.
- 상세 화면정의서는 선언형 원칙과 충돌한다. 레이아웃은 빼고 경로, 이름, 핵심 라벨만 남긴다.
- 계층·병렬 상태가 실제로 있을 때만 statechart를 쓴다. Event-B/Alloy는 조사하지 않았고, 이 독자에게는 비용이 클 것으로 본다.

## (d) 확인하지 못한 것

- 29148의 9개 특성, 25010:2023, 29119-3의 **원문 정의**. 29119-3은 자료를 열지 못했다.
- ISTQB 용어집의 test oracle·testability 정의 문구. 실라버스에서의 쓰임만 확인했다.
- Cockburn 원저의 최소·성공 보장 정의(접속 실패, OpenUP로 대체). Use-Case 2.0은 ACM 페이지가 403이라 검색 요약만 봤다.
- Adzic의 living documentation 본문, DMN 규격 원문, IFML 세부 요소. Patton 페이지에서는 backbone 설명을 찾지 못했다.
- 국내 공공 표준 산출물 가이드의 항목 구성.
- 노후화 연구의 표본 수: arXiv 초록은 3,000개 초과, 저널판 검색 요약은 2,000개 초과로 다르다.
- **이 규칙들이 자율 QA agent의 버그 발견율을 높인다는 직접 실험 근거는 찾지 못했다.** (b)의 순위는 과제 평가로 검증해야 한다.

저장소 파일은 수정하지 않았습니다.
