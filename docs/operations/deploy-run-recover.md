# [B1-08] 배포·실행·복구 문서 — #24

## 현재 판정과 책임

2026-12-07 기준 로컬 실제 Auth/DB의 백업→새 DB 복구→로그인·권한·출력 재조회 리허설43건과 lint/기본 build가 통과했다. 운영 DB 복구·GitHub OAuth·배포 URL의 실제 두 계정 저장/새로고침·실기기 검증은 미수행이다. #24는 자료/리허설 준비만으로 Close하지 않는다. 12/9 최종 배포 SHA와 아래 실제 결과를 F1이 확인해야 한다.

선행 #64 → #68 → #71 → #74는 아직 리뷰/병합 단계다. 이 PR은 #74 위에 #24 변경만 분리하며 #23 데모 준비와는 별도 PR이다. 최종 main merge, Production migration/배포/복구 실행은 조장이 담당한다. 이 문서를 작성하면서 운영 DB에 접근/변경하거나 기존 컨테이너를 중단하지 않았다.

## 환경과 실행

| 항목 | 현재 코드의 위치/의미 | 확인 |
|---|---|---|
| NEXT_PUBLIC_SUPABASE_URL | browser client와 auth callback이 사용하는 대상 Supabase URL | Preview/Production이 의도한 프로젝트인지 각각 확인 |
| NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY | 같은 프로젝트의 publishable key | URL과 같은 프로젝트인지 확인. 값은 보고서에 복사하지 않음 |
| GitHub provider 설정 | Supabase Auth 관리 설정의 client ID/secret | F1이 관리. browser용 환경변수로 만들지 않음 |
| Auth URL/redirect 허용 | 현재 origin의 `/auth/callback`으로 돌아오는 코드 | Production/허가된 Preview callback 주소와 로그인 후 복귀 확인 |
| service_role/DB 관리자 비밀 | browser 코드에 사용하지 않음 | URL/스크린샷/PR/결과 JSON에 넣지 않음 |

현재 범위의 필수 앱 환경변수는 위 공개2개다. 미병합 초안/OpenAI 작업의 설정을 이미 배포된 필수값으로 간주하지 않는다. 변경 시 Vercel의 실제 대상 환경에 설정하고 새 빌드로 확인한다. GitHub OAuth의 외부 설정 완료는 로컬 이메일 Auth 성공으로 대신하지 않는다.

```sh
cd web
npm ci
npm run lint
npm test
npm run build
# 개발 확인은 web 디렉터리에서:
npm run dev
```

Git 저장소 업데이트는 저장소 checkout 기준으로 하며 `web`은 npm 패키지 위치다. 사용 중인 로컬 설정/변경은 먼저 확인하고 다른 사용자의 수정이나 `.env.local`을 덮어쓰지 않는다.

## 배포 순서

1. F1이 실제 배포 대상 main SHA, 선행 PR 승인/병합 여부, 대상 Supabase 프로젝트/권한을 확인한다. 소스 SHA와 Vercel 배포 SHA를 각각 기록한다.
2. 대상 DB의 현재 테이블/열/RPC와 migration 이력을 읽기 전용으로 확인한다. 과거 수동 적용 여부를 확인하지 않고 `db push/reset` 또는 migration 전체 재실행을 하지 않는다. 이 작업은 운영의 현재 적용 상태를 확인하지 않았다.
3. 변경 전에 사용 중인 백업 방법/복구 권한과 복구 지점을 확보하고, 현재 앱/DB 조합의 정상 상태를 기록한다.
4. 확인한 누락 migration만 의존 순서대로 적용한다. 기존 파일은 202611140001 → 202611160001 → 202611190001 → 202611220001 → 202611250001 → 202612020001 → 202612060001 순서다. 각 파일의 transaction/실패 결과를 확인한다. seed/demo는 schema migration이 아니며 운영에서 자동 실행하지 않는다.
5. 새 열/RPC를 확인한 다음 새 웹을 배포한다. 새 helper를 먼저 배포하면 version/RPC 미존재 오류가 날 수 있다. RPC schema cache가 갱신되지 않았으면 관리자가 `notify pgrst, 'reload schema';`를 실행하고 다시 확인한다.
6. 허가된 두 실제 계정으로 Preview 검증 후 조장이 Production 반영을 판단한다. 사용자/계정 ID는 익명화해 증거에 적으며 비밀값은 남기지 않는다.

읽기 전용 schema 점검 예시(확인한 대상 DB에서):

```sql
select to_regclass('public.teams'), to_regclass('public.team_memberships'),
       to_regclass('public.residents'), to_regclass('public.observations'),
       to_regclass('public.observation_revisions'), to_regclass('public.observation_reflections');
select column_name, data_type from information_schema.columns
 where table_schema='public' and table_name='observations' order by ordinal_position;
select p.proname, pg_get_function_identity_arguments(p.oid)
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.proname in
 ('create_observation','update_observation','prepare_observation_export','set_observation_reflection','list_latest_visible_observations');
```

## 백업·복구 리허설

실행은 저장소 루트, Docker Desktop/Python3/Node와 기존 web 의존성만 필요하다. Supabase 계정·프로젝트 소유권·운영 키가 필요 없다.

```sh
python3 supabase/tests/check_integration.py --restore-check --output-dir /tmp/careit-recovery-evidence
```

기본 #22의 실제 로컬 GoTrue/PostgreSQL/PostgREST 검사에 선택적인 복구 검사를 추가했다.

- 가상 계정/기록을 만든 원본에서 `public`과 `auth`의 custom-format archive를 만든다. 파일은 고유 이름·0600 권한이며 기존 파일을 덮어쓰지 않는다.
- 별도의 새 PostgreSQL 컨테이너를 만들고 그 대상에만 clean/restore한다. 임의 URL/기존 DB를 restore 대상으로 받는 옵션은 없다. source는 삭제/초기화하지 않는다.
- 소유자/ACL/RLS를 보존해 teams/residents/memberships/observations/revisions/reflections/events 7개 테이블의 값이 동일한지 확인한다.
- 복구한 실제 Auth에서 기존 사용자/세션 확인과 비밀번호 로그인, 복구 DB의 인증된 출력 값/상태 동일성, 미소속 사용자의 접근 차단을 확인한다.
- 이후 원본의 새 로그인/refresh/logout/소속 해제 검사도 마친 뒤 이 실행이 만든 모든 임시 서비스를 제거한다. 다른 프로젝트 컨테이너는 건드리지 않는다.

결과는 `integration-results.json`, `fictional-records.csv`, `fictional-backup-<실행별ID>.dump`다. archive에는 가상 Auth 데이터가 있으므로 저장소/PR에 올리지 않는다. 공유하는 [검증 결과](../qa/b1-08-2026-12-07-recovery.json)는 검사 이름/판정만 담고 암호·토큰·해시는 담지 않는다.

이 리허설은 같은 PostgreSQL 이미지의 알려진 역할과 설정을 쓰는 **로컬 논리 복구**다. 운영 provider 백업/PITR, 장애 조치, storage 파일, 전체 역할/확장/비밀 설정 복원, 실제 RTO/RPO를 검증한 것이 아니다. JWT 서명/외부 OAuth 설정은 논리 DB archive만으로 복원되지 않으며 별도 관리된다.

## 실제 운영의 백업·복구 판단 절차

F1/DB 관리자는 대상 환경에서 제공되는 백업 방식/보존 기간/복구 권한을 확인해야 한다. 현재 프로젝트의 유료 플랜/PITR 사용 가능 여부는 확인하지 않았으므로 단정하지 않는다.

- 복구 지점의 시각·schema/app 버전·범위·보관 위치·접근 권한을 기록한다. 실제 Auth/개인정보가 든 백업은 암호화/권한 관리하고 PR·메신저·스크린샷에 첨부하지 않는다.
- 먼저 새 격리 대상에서 복원하고 값·건수·작성자/시각·이력·권한·반영 상태·로그인·필요한 별도 파일/설정을 검증한다. 이 문서는 운영 대상의 파괴적 restore 명령을 제공하지 않는다.
- RLS 실패/유실 의심이면 쓰기를 중지하고 영향 범위를 보존한 뒤 조장에게 알린다. 임의 행 삭제·역방향 schema 삭제·migration history 조작으로 맞추지 않는다.
- 웹만 이전 버전으로 돌릴 경우도 이전 앱이 새 DB와 호환되는지 확인한다. DB를 과거 지점으로 되돌리면 그 이후의 쓰기가 사라질 수 있으므로 사용자/데이터 책임자의 결정을 먼저 받는다.
- 검증한 복구 지점/방법과 배포 SHA를 승인받은 뒤 전환하고, 두 실제 계정의 저장·새로고침·권한과 실패 경로를 다시 확인한다. 원인·영향·남은 유실 범위를 기록한다.

## 배포 URL의 최종 통과표

| 항목 | 기대 결과 | 현재 실제 결과 |
|---|---|---|
| GitHub 로그인/로그아웃/계정 전환 | 현재 사용자만 유지, 이전 자료 제거 | 미검증 |
| 작성자 저장/새로고침 | 17항목·ID·작성자·version 유지 | 미검증 |
| 같은 팀 peer/팀 밖 계정 | 공유 조회/타인 수정 차단/팀 밖 차단 | 미검증 |
| 수정/이력/충돌/실패 재시도 | 중복 없음, 입력 유지, 최신 값 확인 | 미검증 |
| 반영 상태/출력/새로고침 | version별 값·상태 일치, 출력 자체로 상태 변경 없음 | 미검증 |
| CSV/PDF/휴대폰 | 한글·줄바꿈·17항목·인쇄 페이지 나눔·조작 확인 | 미검증 |
| 비교/인계/운영 실제 adapter | mock과 구별된 실제 권한/저장/전체 조회 | 미연결 gate 유지 |

12/7 읽기 전용 API 점검은 #74의 보고서에 있다: 무인증401/미연결503 및 detail GET405이며, 실제 계정 저장 성공의 증거가 아니다. #23 가상 데이터/사용자 테스트 절차도 별도 PR이다. 이 표의 미검증을 실제 결과로 채우고 지정 리뷰·main 반영·Production 확인 후 #24 완료를 판단한다.
