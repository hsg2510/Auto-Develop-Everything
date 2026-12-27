# 공통 개발 절차

[설치](../specs/ade-init.md) · [공급자](../specs/ai-provider.md) · [지도](../specs/code-map.md)

- ADE-INIT-21/22는 workflow 빌드 → init 변경 계획 → 양쪽 스킬로 이어진다. 설치기가 이전 원본을 식별하고 충돌 시 쓰기 전에 중단한다. 신규·반복·편집 설치를 비교한다.
- AI-PROVIDER-15/16은 providerOption과 기존 advisorOf 전략을 재사용한다. CLI가 옵션 우선순위와 종료 상태를 소유한다. QA 보고서를 작성한 후 누락을 실패로 알린다.
- CODE-MAP-01/02는 CLI → bootstrap → ProjectFiles 및 기존 ModelCli 어댑터를 사용한다. 명세별 설명 포트는 제목 목록을 받아 검증한 문자열을 반환한다. SDK별 프로세스를 복제하지 않는다. 렌더러는 HTML 이스케이프를 책임지고 게시자는 검증이 끝나기 전 파일을 변경하지 않는다. 공급자 대역으로 실패와 교체를 검증한다.
- 설치 담당은 init과 설치 테스트, 스킬 담당은 원본과 배포 문서, 공급자 담당은 providerOption과 QA 실행, 통합 담당은 코드 지도와 배포 검증을 맡는다. 공통 명령은 ade code-map [--ai] [--provider claude|codex]이다.

## 구현 진입 가능

MapSummaryPort 선언과 기존 QA 계약의 타입 검사가 통과했다. 설치와 공급자 변경은 기존 진입점을 유지한다. 지도는 CLI에서 검증된 스냅샷을 받아 표시하고 게시 직전에 입력을 재확인한다. 검증 실패나 사용자 파일 충돌 시 원본이 남아야 한다.
