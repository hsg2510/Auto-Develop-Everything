# 도메인 명세 파일 형식 초안

상태: **초안 0.1 · 미구현.** 탐색 결과를 자동 개발에 넘길 때 쓸 `domain-spec.json`의 형식을 제안합니다.

`feature-map.json`은 “무엇을 눌렀고 어떻게 바뀌었는지”를 담습니다. 도메인 명세는 그 기록에서 “무엇을 다루고 어떤 규칙으로 움직이는지”만 추립니다.

## 원칙

1. **모든 내용에 확인 정도를 적습니다.** 추측을 사실처럼 넘기지 않습니다.
2. **모든 내용에서 근거를 찾을 수 있어야 합니다.** ID는 같은 실행의 `feature-map.json`에 있는 값을 그대로 씁니다.
3. **모르는 것도 결과입니다.** 확인하지 못한 내용은 빼지 않고 `unknowns`에 남깁니다.
4. **구현 방법은 정하지 않습니다.** 테이블 설계, API 주소, 프레임워크는 개발 단계에서 정합니다.

## 전체 구조

| 항목         | 답하는 질문                      | 지금 있는 재료                                             |
| ------------ | -------------------------------- | ---------------------------------------------------------- |
| `source`     | 어느 실행에서 나왔나?            | `serviceId`, `runId`, `revision`, `partial`                |
| `roles`      | 누가 쓰나?                       | `scope.role`, `features[].roles`                           |
| `entities`   | 무엇을 다루나?                   | `insight.entities`, 소스 분석의 `entity`                   |
| `relations`  | 서로 어떻게 연결되나?            | 소스 분석의 `refers`. 브라우저만으로는 알 수 없음          |
| `operations` | 무엇을 할 수 있나?               | `insight.entities[].operations`, `features`                |
| `rules`      | 어떤 조건과 제한이 있나?         | 필드의 `rules`, `insight.conditions`, 소스 분석의 `needs`  |
| `flows`      | 어떤 순서로 목적을 이루나?       | `scenarios`, `insight.routes`                              |
| `unknowns`   | 무엇을 모르고, 누가 정해야 하나? | `pending`, `guesses`, 소스 분석의 `candidates`·`conflicts` |

### 공통 항목

`entities`, `fields`, `relations`, `operations`, `rules`, `flows`의 각 항목은 다음 두 값을 가집니다.

- `status`: 확인 정도

    | 값          | 뜻                                     | 개발할 때                             |
    | ----------- | -------------------------------------- | ------------------------------------- |
    | `confirmed` | 실행하거나 실험해서 결과를 봤습니다.   | 그대로 구현합니다.                    |
    | `stated`    | 화면이나 코드에 있지만 실행은 안 했음. | 구현하되 테스트로 다시 확인합니다.    |
    | `guess`     | AI의 추측이며 뒷받침하는 관찰이 없음.  | 사람이 확인하기 전에는 쓰지 않습니다. |

- `basis`: 근거. `featureIds`, `evidenceIds`, `factIds`(소스 분석) 중 있는 것만 적습니다. `guess`가 아니면 하나 이상 필요합니다.

### 항목별 내용

- **`entities[].fields[]`**: `name`, `type`, `required`, `options`. `type`은 `text`, `number`, `date`, `boolean`, `choice`, `unknown` 중 하나입니다.
- **`relations[]`**: `from`, `to`, `kind`. `kind`는 `one-to-one`, `one-to-many`, `many-to-many`, `unknown` 중 하나입니다.
- **`operations[]`**: `entityId`, `effect`(`create`·`read`·`update`·`delete`), `roles`, `result`. `result`는 관찰한 결과이며 보지 못했으면 `null`입니다.
- **`rules[]`**: `kind`, `appliesTo`, `statement`. `kind`는 `input`(입력 제한), `access`(권한), `condition`(선행 조건) 중 하나입니다.
- **`flows[]`**: `goal`, `role`, `steps`. 각 단계는 `operationId`를 가리키거나, 단순 이동이면 `null`과 설명만 적습니다.
- **`unknowns[]`**: `about`, `question`, `reason`, `blocking`. `blocking`이 `true`면 답이 나오기 전에는 관련 부분을 개발하지 않습니다.

`unknowns[].reason`은 다음 중 하나입니다.

| 값            | 뜻                                     |
| ------------- | -------------------------------------- |
| `not-tried`   | 정책이나 한도 때문에 실행하지 않았음   |
| `no-access`   | 로그인이나 권한이 없어 보지 못했음     |
| `not-visible` | 서버 안의 동작이라 화면으로 알 수 없음 |
| `conflict`    | 화면과 코드가 서로 다름                |
| `unverified`  | AI의 추측뿐이라 사람의 확인이 필요함   |

## 예시

가상의 온라인 강의 서비스입니다. 이름과 ID는 모두 지어낸 값입니다.

```json
{
    "specVersion": "0.1",
    "source": {
        "serviceId": "svc-example",
        "runId": "run-example",
        "revision": 120,
        "partial": true
    },
    "roles": [
        { "id": "guest", "name": "방문자" },
        { "id": "member", "name": "회원" }
    ],
    "entities": [
        {
            "id": "course",
            "name": "강의",
            "status": "stated",
            "basis": { "featureIds": ["f_course_list"], "evidenceIds": ["e-101"] },
            "fields": [
                {
                    "id": "course.title",
                    "name": "제목",
                    "type": "text",
                    "required": true,
                    "options": [],
                    "status": "stated",
                    "basis": { "evidenceIds": ["e-101"] }
                }
            ]
        },
        {
            "id": "enrollment",
            "name": "수강 신청",
            "status": "confirmed",
            "basis": { "featureIds": ["f_enroll"], "evidenceIds": ["e-140"] },
            "fields": [
                {
                    "id": "enrollment.memo",
                    "name": "남길 말",
                    "type": "text",
                    "required": false,
                    "options": [],
                    "status": "stated",
                    "basis": { "evidenceIds": ["e-138"] }
                }
            ]
        }
    ],
    "relations": [
        {
            "id": "course-enrollment",
            "from": "course",
            "to": "enrollment",
            "kind": "one-to-many",
            "status": "stated",
            "basis": { "factIds": ["fact-enrollment"] }
        }
    ],
    "operations": [
        {
            "id": "enroll",
            "name": "수강 신청하기",
            "entityId": "enrollment",
            "effect": "create",
            "roles": ["member"],
            "result": "신청 내역에 강의가 추가됨",
            "status": "confirmed",
            "basis": { "featureIds": ["f_enroll"], "evidenceIds": ["e-140"] }
        }
    ],
    "rules": [
        {
            "id": "memo-length",
            "kind": "input",
            "appliesTo": "enrollment.memo",
            "statement": "최대 200자",
            "status": "stated",
            "basis": { "evidenceIds": ["e-138"] }
        },
        {
            "id": "enroll-needs-login",
            "kind": "access",
            "appliesTo": "enroll",
            "statement": "로그인해야 신청할 수 있음",
            "status": "confirmed",
            "basis": { "featureIds": ["f_enroll"], "evidenceIds": ["e-122"] }
        }
    ],
    "flows": [
        {
            "id": "take-course",
            "goal": "강의를 골라 수강 신청한다",
            "role": "member",
            "steps": [
                { "description": "강의 목록에서 강의를 연다", "operationId": null },
                { "description": "수강 신청 버튼을 누른다", "operationId": "enroll" }
            ],
            "status": "confirmed",
            "basis": { "evidenceIds": ["e-101", "e-140"] }
        }
    ],
    "unknowns": [
        {
            "id": "full-course",
            "about": "enroll",
            "question": "정원이 찬 강의를 신청하면 거절하나, 대기자로 등록하나?",
            "reason": "not-tried",
            "blocking": true
        }
    ]
}
```

## 파일을 만들 때 검사할 것

- `entityId`, `from`, `to`, `appliesTo`, `operationId`, `about`, `roles`가 명세 안에 있는 ID를 가리킨다.
- `basis`의 ID가 같은 실행의 `feature-map.json`에 있다.
- `guess`가 아닌 항목에는 근거가 하나 이상 있다.
- `guess`인 항목마다 그 항목을 가리키는 `unknowns`가 있다.
- 결과를 보지 못한 `operations`는 `confirmed`가 될 수 없다.

## 정해야 할 것

1. **사람의 답을 어디에 저장할지.** 명세는 탐색할 때마다 다시 만들므로 답을 같은 파일에 쓰면 사라집니다. 답은 `domain-answers.json`에 따로 두고 합치는 방식을 제안합니다.
2. **여러 실행을 합칠지.** 0.1은 실행 하나만 다룹니다.
3. **디자인을 넣을지.** 0.1은 제외합니다. 색과 글꼴은 `insight.designs`에 이미 있습니다.
