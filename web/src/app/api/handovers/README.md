# 인계 생성·조회·상태 변경 API

기준: `main@f9574dc`, PR #41의 생성·목록·수신 확인 구현 및 [2026-11-20 B2-01 최종 합의](https://github.com/jaehjung0102/careit/issues/25#issuecomment-7027267875). `b2-01-draft-3` 응답 버전 문자열은 호환을 위해 유지한다. 이 폴더는 B2 담당 영역이며 공용 타입·패키지·F2 화면·B1 DB는 변경하지 않는다.

## 흐름

1. 화면이 인계 ID, 어르신/원기록/담당자 ID, 확인된 사실, 후속 확인 항목, 기한을 보낸다.
2. 서버가 토큰·권한을 검증하고 요청 형식을 확인한다.
3. 처음 받는 ID라면 미래 기한을 확인하고 `sent`, version 1, 서버 작성자/시각, 미체크 항목을 만든다.
4. 저장 어댑터가 인계·생성 이벤트·최초 요청을 한 트랜잭션으로 저장한 뒤 201을 반환한다.
5. 같은 사용자의 동일 요청 재시도는 현재 인계를 200으로 반환한다. 다른 내용으로 같은 ID를 쓰면 409다.

## 목록 조회

`GET /api/handovers`는 접근 가능한 인계를 `created_at DESC, id DESC`로 반환한다. 읽기만으로 수신 확인이나 상태 변경을 하지 않는다.

- 선택 조건: `resident_id`, `assignee_id`, `status`(cancelled 포함), `overdue=true|false`.
- `resident_id`는 공백만으로 구성되지 않은 1~100자의 문자열이다. 생성·조회·다음 페이지 요청에서 저장된 대소문자를 유지한다. 인계·담당자·관찰 기록 ID는 계속 UUID로 검증한다.
- `limit`은 기본 20, 1~100. 알 수 없는 조건·중복 query key·잘못된 값은 400이다.
- 응답은 `data: Handover[]`와 `meta.next_cursor`. 빈 결과는 200, `data: []`, `next_cursor: null`이다. 저장 장애를 빈 결과로 바꾸지 않는다.
- 다음 페이지가 있으면 마지막으로 반환한 행의 시각/ID로 cursor를 만든다. 다음 요청에 같은 조건과 cursor를 전달한다. 사용자, 조건 또는 limit을 바꾸면 첫 페이지부터 시작한다.
- cursor는 페이지 위치 정보이며 인증 토큰이 아니다. 매 요청마다 현재 접근 권한을 다시 확인한다. cursor를 변경해도 권한이 늘어나지 않아야 한다.
- 한 번의 조회에 고정한 현재 시각으로 overdue를 계산한다. 완료·취소는 제외하며 기한과 같은 순간은 초과가 아니다. `overdue=false`는 종료 건도 포함한다.
- 정렬 위치를 사용하는 페이지 구분이다. 실제 데이터/상태가 조회 중 바뀔 수 있으며 전체 목록의 고정 snapshot을 제공하는 계약은 아니다.

## 명시적 수신 확인

`PATCH /api/handovers/{id}`에 아래 JSON을 보낸다. 아래는 수신 확인 예시다. `start`, `complete`, `reassign`, `cancel`의 입력은 [API 계약 8절](../../../../../docs/api.md)을 따른다.

```json
{
  "request_id": "40000000-0000-4000-8000-000000000001",
  "expected_version": 1,
  "action": "acknowledge"
}
```

- 현재 접근 가능한 인계의 지정 수신자만 새 수신 확인을 할 수 있다. 발신자가 다른 담당자 대신 확인하면 403, 없거나 접근 불가능하면 404다.
- 신규 요청의 버전이 다르면 409 `VERSION_CONFLICT`. 현재 버전이 맞아도 `sent`가 아니면 409 `INVALID_TRANSITION`이다. 화면은 새 데이터를 받아 사용자가 다시 판단하도록 한다.
- 성공 시 `acknowledged`, version +1, 서버의 `acknowledged_at`을 저장한다. 이벤트에 수행자·시각·이전/새 상태·버전을 기록한다. 응답은 `data: { handover, event }`, 200이다. 작업 시작이나 완료로 처리하지 않는다.
- 이미 기한이 지난 `sent` 인계도 확인할 수 있으며 overdue를 숨기지 않는다.
- 같은 사용자·인계·request_id·내용 재시도는 현재 인계와 최초 이벤트를 반환한다. 재시도 확인을 신규 버전/상태 검사보다 먼저 하되 현재 접근 권한은 반드시 다시 검사한다. 같은 요청 ID의 다른 내용은 409 `IDEMPOTENCY_CONFLICT`이다.
- 화면은 응답 유실/일시 저장 실패 때 같은 요청 ID와 내용을 유지한다. 새로운 사용자 동작에는 새 요청 ID와 최신 버전을 사용한다.
- 인계 행·이벤트·요청 기록은 한 번에 저장해야 한다. 테스트 저장소는 저장 직전 장애 주입과 동시 요청을 검증하며, 실제 DB의 원자성은 B1 연결 후 별도로 확인한다.

## 12/13 저장 연결

서버는 요청마다 사용자 토큰을 확인하고 같은 토큰으로 조회한다. B1 검토용 로컬 예시는 docs/qa/b2-local/handovers.sql이다. 운영 migration이 아니다. 실제 DB에서는 b2_write_handover가 인증된 사용자와 잠긴 행을 기준으로 권한, 재시도, 전이, 이벤트 저장을 한 트랜잭션에서 수행해야 한다. TypeScript 상태 전이 콜백은 메모리 테스트용이며 실제 RPC에서 다시 검증해야 한다. b2_read_handover, b2_list_handovers, b2_operations_snapshot도 같은 접근 범위를 사용한다. 담당자와 송신자 및 팀 관리자만 볼 수 있는 정책을 제안한다.

## 구현 범위

- `_lib/validation.ts`: 입력 형식·길이·중복·날짜 검증.
- `_lib/create-handover.ts`: 인증/권한/저장 어댑터를 받아 생성 요청을 처리한다.
- `_lib/list-handovers.ts`, `list-query.ts`: 목록 조회, 조건 검증과 다음 페이지 cursor를 처리한다.
- `_lib/handover-detail.ts`: 접근 가능한 인계의 상세·버전 순 이력을 조회하고 다섯 상태 변경 동작의 조건을 검사한다.
- `_lib/http.ts`: 생성/목록의 인증 진입과 오류 응답 형식을 공유한다.
- `_tests/fixture.ts`: 가상 계정·원기록과 **테스트 전용 메모리 저장소**. 앱 경로에서 import하지 않는다. 재시작 시 사라지며 실제 시설 권한 검증이 아니다.
- `route.ts`, `[id]/route.ts`: `POST`/`GET /api/handovers`, `GET/PATCH /api/handovers/{id}`를 등록한다. Supabase 사용자 검증 실패 시 401, B1 RPC 미설치 시 503 `DEPENDENCY_NOT_READY`. 토큰 형식만 보고 인증 성공으로 간주하거나 mock 성공을 반환하지 않는다.
- #58에서 상세와 상태 변경 규칙을 가상 데이터로 검증했다. F2 화면 연결, B1의 실제 저장·시설 권한 검증은 남아 있다.
- 음성의 초기 기술 검증은 [`lib/ai/voice-feasibility`](../../../lib/ai/voice-feasibility/README.md)에 정리했다. 브라우저 합성음 녹음과 로컬 한국어 전사를 시험했으나 의미 오류·무음의 허위 전사가 발견되어 사용자 검토가 필요하다. 11/21에는 별도 로컬 페이지에서 사람 1명의 Mac 마이크·전사·수동 수정도 확인했다. 휴대폰 음성·AI/저장 전체 흐름 연결은 후속 과제다.

## B1 어댑터 연결 시 필요한 계약

- `authenticate`: Supabase에서 토큰을 검증하고 서버가 확인한 사용자 ID 반환.
- `authorizeCreate`: 작성 권한, 어르신, 같은 시설의 수신자, 양쪽 사용자의 모든 원기록 접근/어르신 일치 확인. 재시도도 확인.
- `repository.createOnce`: ID 충돌·최초 정규화 요청·현재 접근 권한을 확인하고 인계/이벤트/요청을 원자적으로 저장. 동일 ID 동시 요청에도 한 건만 생성. 재시도 시 `build()`를 호출하지 않고 현재 행을 반환. 숨겨진 ID는 404, 다른 내용은 409.
- `repository.listVisible`: 검증된 사용자와 현재 시설/원기록 접근 정책으로 먼저 범위를 제한하고 조건·정렬 위치를 적용한다. 정렬은 생성 시각 내림차순, 동률이면 ID 내림차순. `limit + 1`개 이하를 조회해 다음 페이지 여부를 판단한다. 수신자/어르신 필터를 권한으로 사용하지 않는다.
- `repository.readVisible`: 현재 접근 가능한 행과 해당 행의 전체 이벤트를 일관된 스냅샷으로 반환한다. 없거나 숨겨진 인계는 null로 반환한다.
- `repository.changeOnce`: 현재 자원 접근 확인 후 기존 요청을 확인한다. 새 요청은 잠긴 최신 행으로 수신자/버전/상태를 검사하고 행·이벤트·요청을 한 트랜잭션으로 저장한다. 같은 요청의 재시도에는 변경 함수를 다시 실행하지 않는다. 실패 시 세 가지 모두 원상태여야 한다.
- 목록용 fixture는 발신자/수신자와 가상 시설의 어르신 1·2만 허용하는 테스트 정책이다. 실제 시설 역할/RLS 정책을 확정한 것이 아니다.
- 메모리 테스트의 동시성 검증은 단일 프로세스 범위이며 DB 트랜잭션 검증을 대신하지 않는다. B1 PR merge 후 실제 저장·권한·동시성 검증을 추가한다.

## 11/20 합의와 현재 구현의 대응

| 합의 | 현재 구현/검증 경계 |
|---|---|
| 다섯 인계 상태와 취소의 기한 초과 제외 | `contract.ts`에 다섯 상태와 제외 계산. 수신 확인·시작·완료·취소·담당 변경까지 가상 데이터로 검증 |
| 서버가 확인한 사용자와 현재 자원 권한 | 요청별 Supabase 사용자 검증 및 RLS 적용. B1의 운영 RPC 연결 대기. 테스트 fixture의 허용 여부를 실제 시설 RLS로 간주하지 않음 |
| 같은 팀 송신자/관리자의 사유 있는 취소·담당 변경 | 저장 어댑터가 같은 팀의 송신자/관리자인지, 새 담당자가 어르신 및 원기록에 접근 가능한지 확인. 실제 시설 정책 연결은 B1과 협의 |
| 상태·version·이벤트·재시도의 원자적 처리 | createOnce/changeOnce 어댑터 계약과 메모리 테스트. 실제 DB 트랜잭션은 B1 연결 후 별도 검증 |
| 입력·관찰 시각·미확인·수분 비교 | `docs/api.md`에 합의 반영. 관찰 DTO/DB/UI 및 비교 계산은 후속 담당 작업으로 유지 |

F2 검토에서는 정상 생성/목록/수신, 빈 목록, 401/403/404/409/422/503, 기존 입력 보존과 mock/실제 구분을 확인한다. PR #41 병합이나 #25 종료 자체는 #26 지정 리뷰 완료를 뜻하지 않는다.

## 로컬 검증

`web/`에서 설치된 TypeScript와 Node 테스트 도구를 사용한다. 새 의존성이나 공용 패키지 설정 변경은 없다.

```sh
node node_modules/typescript/bin/tsc --strict --skipLibCheck --target ES2022 --module commonjs --moduleResolution node --esModuleInterop --outDir ../../test-build src/app/api/handovers/_tests/*.ts
node --test ../../test-build/_tests/*.test.js
node ../../test-build/_tests/demo.js
node ../../test-build/_tests/list-demo.js
node ../../test-build/_tests/acknowledge-demo.js
npm run lint
npm run build
```

데모 시각은 2026-11-17 18:00 KST, 기한은 같은 날 21:00 KST로 고정한다. 결과의 `meta.data_source`는 `mock`이다. 데모 파일을 공개 API로 연결하지 않는다.
