# B2-03 초안 생성과 승인 (12/13)

Supabase Auth에서 사용자 토큰을 확인한 뒤, 같은 토큰으로 단일 팀과 어르신 접근 권한을 조회한다. 생성 전 권한 검사를 통과해야 서버의 OpenAI 설정을 읽는다. 시연은 가상 사례만 사용한다.

1. F1은 원문과 확인한 17개 값, 시각, 수분 측정 조건을 담은 V3 입력으로 POST /api/drafts를 호출한다. 응답은 검토용이다. 입력 변경 시 revision을 올리고 다시 생성한다.
2. 명시적으로 확인한 뒤 POST /api/drafts/approval에 {id, input, confirmed: true, confirmed_revision, approved_text}를 보낸다. id는 새 기록 UUID이며 재시도할 때 유지한다. input은 생성에 사용한 전체 입력이다. 문장은 해당 입력에서 허용하는 문구와 원문만 가능하다. 별도 편집은 입력 수정 후 재생성한다.
3. GET /api/drafts/approval?id=<UUID>로 현재 승인 버전을 재조회한다. 원문, 입력 revision, 승인 문장, 확인자, 확인 시각 및 저장 버전을 비교한다. 이전 기록 수정 후 재승인되지 않은 버전은 조회하지 않는다.
4. 저장과 조회에는 #83의 `supabase/migrations/202612130001_approved_observations.sql`을 사용한다. 별도 승인 테이블을 만들지 않는다. 승인 RPC가 없는 환경에서는 503으로 중단한다. 미관찰 항목을 임의 값으로 채우지 않는다. 코드 병합 후에도 운영 DB 적용 여부와 #82 화면 연결을 별도로 확인한다.

## 생성 경로
- Bearer 헤더 없음/잘못된 형식: 401 `UNAUTHENTICATED`.
- Bearer 형식이 있어도 의존 서비스가 미연결이면 503 `DEPENDENCY_NOT_READY`. 토큰을 검증했다는 뜻이 아니며 mock 초안을 반환하지 않는다.
- 성공과 오류 JSON에 `Cache-Control: no-store`를 붙인다. 생성은 200이며 저장/승인을 수행하지 않는다.
- POST 이외 메서드는 Next.js의 기본 405 처리이며 OPTIONS는 프레임워크가 제공한다.

## 실제 서비스를 연결한 뒤의 순서

1. `authenticate(token)`: B1의 서버 인증으로 토큰을 검증하고 사용자 ID를 반환한다. 단순 JWT decode, 요청 본문의 사용자/역할/팀 ID로 대체하지 않는다.
2. JSON 형식과 입력을 확인한다. 알 수 없는 입력 키는 400, 필수값/선택값/시각/명확한 원문 모순은 422와 필드 경로를 반환한다. 본문을 읽고 오류를 노출하기 전에 인증한다.
3. `authorizeResident(actor, residentId)`: 현재 사용자의 대상 접근 및 초안 생성 권한을 검사한다. 보이지 않거나 없는 대상은 404, 볼 수 있으나 작성 권한이 없으면 403이다.
4. `generateDraft`: 20개 사실에 대한 허용 문구 검사와 원문 보존, 10초 공급자 제한, timeout/provider_error/invalid_output 템플릿 대체를 적용한다. 내부 구현과 한계는 `web/src/lib/ai/drafts/README.md`를 참고한다.
5. 200 응답은 입력 revision, 대상 ID, 생성 방식, 대체 이유와 `requires_confirmation: true`를 유지한다. F1 화면은 현재 입력과 일치하는 응답만 보여주고, 원본과 초안을 사람이 확인해야 한다. 이 경로에는 DB 저장 기능이 없다.

## 어댑터와 오류

`createPostDraft(dependencies)`의 `DraftHttpDependencies`가 서버 전용 연결점이다. `authenticate`, `authorizeResident`, `provider`가 모두 필요하며 `now`와 `timeoutMs`는 서버 설정/시험용이다. OpenAI용 `createOpenAIPostDraft({ authenticate, authorizeResident, openai })`가 같은 경계를 사용한다. `openai`에는 승인된 서버 키와 모델 설정만 전달하며, 키만 있다고 인증을 생략하지 않는다. 실제 앱의 `route.ts`는 `createOpenAIPostDraft()`로 인자를 주지 않아 계속 401/503을 반환한다.

조합 함수는 인증 → 입력 검사 → 대상 권한 검사 이후에 OpenAI 어댑터를 생성한다. 누락된 키는 서버 시작을 깨뜨리지 않고 요청 오류 경계에서 503으로 반환한다. 서버 환경 읽기는 `openAIDraftOptionsFromEnv`로 별도 처리할 수 있으며 배포 환경에 키가 자동 복사되는 기능은 없다. 실제 B1 어댑터를 연결할 때 요청별 토큰/DB 문맥을 격리해야 한다.

인증/접근 어댑터는 알려진 실패를 `_lib/http.ts`의 `DraftHttpError`로 변환한다. 원래 오류 메시지를 그대로 전달하지 않는다.

| 코드 | HTTP | 처리 |
|---|---|---|
| `UNAUTHENTICATED` | 401 | 세션 재확인 |
| `FORBIDDEN` / `NOT_FOUND` | 403 / 404 | 생성 중단, 입력 유지 |
| `RATE_LIMITED` | 429 | `Retry-After` 초와 `retryable: true` |
| `SERVICE_UNAVAILABLE` | 503 | 재시도 가능 |
| `DEPENDENCY_NOT_READY` | 503 | 설정 준비 필요, 자동 재시도 대상으로 표시하지 않음 |
| 알 수 없는 예외 | 500 `INTERNAL_ERROR` | 일반 메시지, 토큰/원문/stack/상위 서비스 오류 내용 비노출 |

429 응답 변환은 준비되어 있으나 앱의 실제 호출 빈도 제한 서비스는 미연결이다. 공급자의 HTTP 429(`insufficient_quota` 포함)·5xx·네트워크 장애는 검증된 입력에서 `provider_error` 템플릿으로 대체하며 사람이 확인해야 한다. OpenAI의 400/401/403/404는 503 `DEPENDENCY_NOT_READY`다. 배포 전 실제 계정과 비용/요청 제한을 검증해야 한다.

## 확인한 범위와 남은 작업

자동 테스트는 가상 계정/서비스로 HTTP factory와 내부 생성기를 실행한다. 빈 인증·가짜 공급자는 `_tests`에만 있으며 실제 route에 연결하지 않는다. 2026-11-25에는 별도 로컬 handler에서 가짜 인증/대상 확인 + **실제 OpenAI**로 가상 기록 3건을 검사했다. 모두 HTTP 200/llm, 20개 사실 보존, 10초 이내였고 원문은 모델에 전송하지 않은 채 보존했다. 실제 Supabase 인증/RLS, 일반 모델 품질, F1 화면 입력 보존/재확인, B1 최종 snapshot 저장, 휴대폰/Production 전체 흐름을 검증한 것은 아니다.

2026-11-25 확인: #27 공급자 질문에 팀 답변은 없으며 PR #56/#61은 미병합이다. 사용자가 기존 OpenAI 키의 로컬 재사용을 명시적으로 승인했다. 기본 모델 `gpt-6.1-terra`/reasoning `none`은 설정으로 변경 가능하며 팀 최종 모델 결정으로 간주하지 않는다. 키는 테스트 프로세스 메모리에만 로드했고 새 파일/GitHub/Vercel로 복사하지 않았다. F1 #56의 브라우저 SpeechRecognition은 별도 기능이다.

남은 연결: B1 인증·대상 권한 어댑터 → 실제 세션으로 HTTP 성공/실패 검증 → F1 원문/revision/재확인 및 별도 V3/승인 snapshot 저장(#19/#64 범위 밖) → 팀 배포 설정·교차 리뷰·F1 merge·배포 확인. 공급자 어댑터/설정과 실제 호출 근거는 `web/src/lib/ai/drafts/README.md`에 정리했다.

F1이 사용할 B2 client/review helper는 `web/src/lib/ai/drafts/client-request.ts`와 `review-state.ts`에 준비했다. 같은 사이트 POST, 오류 표시, 입력 보존, 수정 후 재확인과 지연 응답 폐기를 다루며 아직 실제 화면에는 연결하지 않았다. 연결 순서와 역할 경계는 해당 폴더 README에 있다.

`web/`에서 기존 TypeScript/Node 도구로 두 계층을 함께 검사한다.

```sh
build_dir=$(mktemp -d)
node node_modules/typescript/bin/tsc --strict --skipLibCheck --target ES2022 --module commonjs --moduleResolution node --esModuleInterop --rootDir src --outDir "$build_dir" src/lib/ai/drafts/_tests/*.ts src/app/api/drafts/_tests/*.ts
node --test "$build_dir/lib/ai/drafts/_tests/"*.test.js "$build_dir/app/api/drafts/_tests/"*.test.js
```
