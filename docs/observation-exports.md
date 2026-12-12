# [B1-05] CSV·PDF 출력 데이터 — #21

## 범위와 적용 순서

할당표의 #21은 프론트 출력 데이터와 기존 프로그램 반영 상태 저장이다. PDF 파일 생성/인쇄 UI는 F2 #13/PR #70, 실제 화면 연결은 #14다. 이번 PR은 F2 화면을 바꾸지 않는다.

#61은 main 병합됐고 GitHub 로그인을 사용한다. 미병합 #64(관찰 version/이력)와 #68(격리 DB 검사)에 이어지는 변경으로 리뷰 base는 #68 브랜치다. #64 → #68 → #21 순서로 main에 반영하며 #64 base는 main으로 정리한다. 조장이 merge하고 배포 후 확인하기 전에는 Issue 완료로 보지 않는다.

DB 관리자는 기존 migration 다음에 `202612020001_observation_exports.sql`을 적용한 뒤 웹을 배포한다. 운영 DB의 적용 여부는 이 작업에서 확인하거나 변경하지 않는다. 과거 작성자·작성 시각·관찰값은 바꾸지 않는다.

## 저장 상태와 권한

- `observation_reflections`: 관찰 ID + **DB 관찰 version**별 상태·상태 revision·서버 변경자/시각. 상태는 `pending | reflected | null`이다.
- migration 이전 기록의 상태는 **null(확인 불가)**이다. 이미 기존 프로그램에 옮겼는지 추정하지 않는다. migration 이후 신규 관찰/수정 버전은 `pending`으로 시작한다.
- 관찰 수정은 새 version의 pending 상태를 만들고 이전 version의 반영 완료는 이력에 보존한다. 예전 원문을 옮긴 사실을 수정본의 완료로 승계하지 않는다.
- `observation_reflection_events`: 상태 변경·요청 UUID의 append-only 이력. 상태 변경과 이력은 한 transaction이다.
- **내보내기·CSV 받기·PDF 저장만으로 완료 처리하지 않는다.** 기존 프로그램에 옮겼다는 사용자의 명시적인 확인 후에만 상태 RPC를 호출한다. 외부 프로그램과 자동 동기화하거나 실제 반영을 자동 검증하는 기능은 아니다.
- 조회는 기존 관찰 RLS 그대로: 개인 기록은 본인, 팀 기록은 현재 팀원. 이름/호실도 residents RLS를 따르므로 개인 기록의 디렉터리가 보이지 않으면 null이다.
- 상태 변경은 현재 작성자 또는 같은 팀 admin만 가능하다. 같은 팀 caregiver는 타인의 팀 기록 출력만 가능하다. 다른 팀·미소속·익명 팀원·소속 해제는 팀 데이터/이력/상태 변경이 차단된다. 기존 익명 개인 기록의 DB RLS는 유지하지만 새 웹 helper는 GitHub 로그인을 요구한다.
- 직접 상태 INSERT/UPDATE/DELETE 및 이벤트 위조/삭제는 허용하지 않는다. 사용자 JWT로 RPC를 호출하며 service_role을 브라우저에 두지 않는다.

## F2/B2 연결 계약

`web/src/lib/db/exports.ts`의 helper와 `export-format.ts`의 타입/공유 출력 표를 사용한다.

```ts
const page = await listObservationExportData({ teamId, limit: 100 });
// next_cursor가 null일 때까지 after로 다음 페이지 조회. 실패하면 전체 결과 완료로 표시하지 않음.
const items = selectedRows.map(({ id, version, reflection_revision }) => ({ id, version, reflection_revision }));
const snapshot = await prepareObservationExport(items);
const table = createExportTable(snapshot); // PDF/인쇄 표도 동일 columns/rows 사용
const csv = exportTableCsv(table);          // UTF-8 BOM/CRLF, 추가 BOM을 붙이지 않음

// 실제 기존 프로그램 반영을 확인한 별도의 사용자 동작에서만:
await setObservationReflection({
  ...items[0], status: "reflected", request_id: crypto.randomUUID(),
});
```

### 조회·선택·출력

- `list_observation_export_data(p_after, p_limit, p_team_id)`는 UUID keyset 페이지다. limit 1~200, 기본 100. `next_cursor`를 끝까지 따라간다. 단일 JSON 반환으로 PostgREST 테이블 max_rows 제한을 페이지 완료로 오인하지 않는다. 팀 필터가 없으면 현재 접근 가능한 개인/팀 기록을 모두 반환하므로 팀 운영 집계에는 명시적인 팀 범위를 사용한다.
- 목록은 선택 UI용이며 페이지 사이에 변경될 수 있다. 출력 직전에 `prepare_observation_export(p_items)`를 호출한다. ID/version/reflection_revision으로 **1~200건**을 선택한다. 중복·잘못된 입력·201건 이상은 422, 하나라도 숨김/누락이면 전체 404, 관찰 또는 상태가 바뀌면 전체 409다. 일부 기록만 성공하거나 200건으로 몰래 자르지 않는다. 더 큰 선택은 UI에서 별도 출력 단위로 나눈다.
- 준비 RPC는 **한 SQL snapshot**의 실제 저장 행과 현재 상태를 함께 반환한다. CSV/PDF는 반환한 snapshot 하나로 만들며 `meta.evaluated_at`(서버 시각)/`data_source: database`를 출력 안내에 표시한다. 이후 수정된 상태까지 인쇄물에 소급 반영되는 것은 아니다. 재출력할 때 다시 준비 RPC를 호출한다.
- 준비 RPC는 상태를 변경하지 않는다. UI가 표시한 오래된 상태를 그대로 출력에 넣지 않는다.

### 열과 누락값

공유 표는 기록 ID/version, 어르신 ID/이름/호실, 관찰/저장 시각, **17개 원문 항목 전체**, 승인 문장, 반영 상태/revision/시각을 제공한다. CSV와 PDF는 같은 표를 사용하고 CSV에서만 따옴표/수식 방지를 적용한다. PDF/React에서는 셀을 text로 렌더링하며 HTML 문자열로 삽입하지 않는다. 긴 표의 페이지 나눔·용지 설정은 F2 인쇄 UI가 담당한다. 29개 열을 한 줄에 축소하기보다 기록별 묶음/줄바꿈으로 같은 셀을 읽을 수 있게 배치해야 한다.

현재 DB에는 실제 관찰 시각과 승인 문장이 없어 `observed_at`/`approved_text`는 **null**이다. created_at을 관찰 시각으로 대체하거나 17항목에서 승인 문장을 만들어 채우지 않는다. 기존 범주형 water를 mL로 바꾸지 않는다. DB version은 AI input revision/승인 상태가 아니다.

PR #70의 임시 `ExportRecord`에서 다음을 조정해야 한다.

1. `observed_at`, `approved_text`, `resident_name`, `room`을 nullable로 받는다. 없는 시각/문장은 “미저장”, 디렉터리 없는 이름/호실은 “미등록”으로 표시하고 어르신 ID를 유지한다.
2. 관찰일 필터를 쓸 때 관찰 시각 없는 행을 저장일로 우회시키지 않는다. 날짜 조건이 있으면 미저장 시각 행을 별도로 안내/제외하고, 조건 없으면 내보낼 수 있어야 한다.
3. `version`, `reflection_revision`을 선택/확인/충돌 처리에 유지한다. F2의 일부 열만 출력하는 mock formatter 대신 공유 표로 17항목을 보존한다.
4. `reflection_status`의 null은 “확인 불가”, pending은 “반영 대기”, reflected는 “반영 완료”다. 조회된 행을 B2 `OperationsObservation`으로 투영할 때 id/created_at/reflection_status를 그대로 전달한다. unknown이 있으면 #29의 pending_reflection은 null이며 0으로 바꾸지 않는다. 팀 범위와 전체 페이지/부분 실패 처리는 B2 실제 repository에서 연결한다.
5. source 표기는 `mock | database`로 맞춘다. #70의 현재 `live` 명칭은 실제 API와 다르다. 공유 다운로드/인쇄만 연결했다고 `/api/operations/summary`의 실제 DB repository까지 완성된 것은 아니다.

### 상태 변경과 오류

한 사용자 동작에 request_id 한 번만 발급하고 결과가 불명확하면 같은 ID·같은 version/revision/status로 재시도한다. 성공 시 상태 revision과 목록을 갱신한다. 새 확인 동작에만 새 UUID를 사용한다. 이전 성공 요청을 다시 보내도 이벤트는 늘지 않고 현재 version의 상태를 반환한다. 관찰 version이 이미 바뀌었으면 이전 요청 재전송도 VERSION_CONFLICT다.

| code/message | 처리 |
|---|---|
| PT401 / Auth 오류 | 로그인 확인. DB의 미인증 role에는 RPC 권한도 없음 |
| PT403 FORBIDDEN | 조회는 가능하지만 상태 변경 권한 없음 |
| PT404 NOT_FOUND | 없음/접근 불가 구별 없이 전체 출력 취소 |
| PT409 EXPORT_CONFLICT | 선택 행 또는 상태 변경. 다시 조회·선택 확인 후 출력 |
| PT409 VERSION_CONFLICT / REFLECTION_CONFLICT | 관찰/상태 버전 경합. 자동 덮어쓰기 금지, 다시 조회 후 사용자 재확인 |
| PT409 IDEMPOTENCY_CONFLICT | 같은 요청 UUID의 다른 내용. 원래 결과 대조, 자동 새 UUID 저장 금지 |
| PT422 VALIDATION_ERROR | 빈 선택/중복/유효하지 않은 값/200건 초과 등 입력 안내 |

입력·선택은 실패 시 유지하되 이전 snapshot으로 성공을 표시하지 않는다. 상태 변경은 개인정보 출력 자체에 대한 권한을 확장하지 않는다.

## 검증과 남은 확인

```sh
# Supabase 계정 없이 Docker/Python만으로 전체 migration + SQL 5종 검사
python3 supabase/tests/check_comparison.py
# 순수 출력 표/CSV 검사 (저장소 루트에서 web으로 이동)
cd web
build_dir=$(mktemp -d)
node node_modules/typescript/bin/tsc --strict --skipLibCheck --target ES2022 --module commonjs --moduleResolution node --esModuleInterop --outDir "$build_dir" src/lib/db/_tests/export-format.test.ts
node --test "$build_dir/_tests/export-format.test.js"
rm -rf "$build_dir"
npm run lint
npm run build
```

SQL은 fixture JWT claim을 쓰는 실제 PostgreSQL RLS/RPC/trigger 검사로, 실제 hosted Auth 로그인 확인과 다르다. 기존 팀/관찰/수정/비교 회귀와 새 pagination·내보내기/상태 일치·재시도·stale version/revision·권한·metadata 미추정·위조/삭제 차단·rollback을 검사한다. 임시 컨테이너만 사용하며 다른 프로젝트 DB는 변경/중단하지 않는다.

조장 DB migration 적용→Preview의 실제 사용자별 조회/상태 저장/새로고침 유지→F2 #70/#14 화면 연결→CSV/PDF 실파일 확인이 남는다. UI 연결 뒤 사용자는 PC/휴대폰에서 다운로드·한국어/줄바꿈·17개 열·반영 확인/취소·새로고침·충돌 안내, 인쇄/PDF의 긴 표 페이지 나눔을 확인한다. 현 단계의 backend PR만으로 실제 PDF/모바일 검증을 요청하지 않는다. V3 관찰 시각/승인 원문과 서버 API/인계 DB 연결은 #27/#28/#58 및 #22/#30 후속 작업으로 남는다.

### 2026-12-03 자체 검증 결과

- 전체 migration + SQL 5종과 사용자/팀/관찰/이력/반영 상태/event fixture rollback·임시 컨테이너 정리 통과.
- 새 formatter 포함 API/분석/인계/운영/DB 순수 함수 Node 224건, 비교 18건, 음성 3건 통과. lint·기본 production build·diff 검사 통과.
- 별도 업그레이드 검사: #21 이전에 저장한 실제 가상 행의 작성 시각/값 유지, 반영 상태 null/revision 0 보존.
- 실제 격리 PostgREST 16 + 서명된 fixture JWT: JSON 조회/출력 RPC와 composite 단일 상태 응답, 무인증 401·peer 변경 403·stale 출력 409·잘못된 선택 422 확인.
- 동시 연결: 같은 상태 요청 8개는 이벤트 1건, 같은 revision의 다른 요청 8개는 성공 1건/충돌 7건. 최종 이벤트 2건.
- 실제 RPC 출력 snapshot을 공유 표/CSV로 변환해 17항목·version·저장된 반영 상태 일치 확인.
- fixture Auth이며 운영 Supabase Auth/DB와 실제 CSV 다운로드·PDF 파일·실기기 화면 검증을 완료한 것은 아니다.
