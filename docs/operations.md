# 운영 및 트러블슈팅

[README로 돌아가기](../README.md)

배포 절차와 과거 장애 기록이다. 기록의 버전·환경은 현재와 다를 수 있으므로 실제 설정 파일과 함께 확인한다.

OpenAI API 키와 모델 전환 설정: [OpenAI 설정 문서](openai.md).

## 프론트엔드 HTML 보안

- 레슨·챕터·AI 해설은 `frontend/src/components/markdown.js`에서 Markdown 변환 후 DOMPurify로 정제한다. 새 HTML 렌더링 경로도 이 함수를 사용한다.
- Vercel의 `frontend/vercel.json`은 CSP로 인라인 스크립트·eval·외부 프레임 삽입을 차단한다. React 스타일을 위해 인라인 CSS는 허용한다.
- 브라우저 API 요청은 같은 출처의 `/api`를 사용한다. API 도메인이 바뀌면 `frontend/vercel.json`의 외부 rewrite 대상을 갱신한다. 로컬 프록시는 `frontend/vite.config.js`에서 설정한다. `VITE_API_BASE`는 더 이상 사용하지 않는다.
- 로그인은 서버 DB 세션으로 최대 30일 유지한다. 운영 쿠키는 `__Host-ssd_session`, `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`, Domain 미지정이다. 로컬 HTTP 개발에서는 `ssd_session`과 Secure 비활성 설정을 사용한다. 인증 토큰을 localStorage/sessionStorage에 저장하지 않으며, 이전 토큰은 브라우저에서 삭제한다.
- CSRF 비밀값은 세션에 보관한다. `/api/auth/session/`이 반환하는 마스킹된 CSRF 토큰만 메모리에 두고 모든 변경 요청의 `X-CSRFToken`에 넣는다. 로그인·회원가입·로그아웃도 익명 요청부터 CSRF를 검사한다. 로그인 성공 시 Django가 세션 키와 CSRF 비밀값을 교체한다.
- 로그아웃·탈퇴는 서버 세션을 폐기한다. 로그아웃 통신이 실패하면 완료로 표시하지 않는다. 세션 조회의 통신 오류에는 재시도를 제공하며, 네트워크 오류·5xx·일반 권한 오류로 세션을 삭제하지 않는다. 로그인 전 요청에서 늦게 돌아온 401도 새 로그인을 해제하지 않는다.
- 다른 탭의 로그인으로 CSRF가 바뀌면 검증에서 거부된 요청에 한해 토큰을 갱신하고 한 번만 재시도한다. 재조회에서 계정이 달라지면 변경 요청을 재전송하지 않는다. API 응답에는 `private, no-store`를 적용하고 계정 전환 시 메모리 캐시도 비운다.
- 이 변경은 Supabase 권한이나 백업을 변경하지 않는다. 별도로 확인하고 조치해야 한다.

### 로그인 유지 변경 배포

1. Django 기본 세션 테이블(`django_session`)이 대상 DB에 있는지 `python manage.py showmigrations sessions`로 확인하고 미적용이면 `python manage.py migrate`를 실행한다. 새 앱 마이그레이션이나 `seed_foundations`는 필요하지 않다.
2. 백엔드를 먼저 배포한다. 기존 토큰 API는 기존 클라이언트 호환을 위해 유지하며, 새 브라우저 엔드포인트 `/api/auth/session/` 및 하위 login/signup/logout은 토큰을 반환하지 않는다.
3. 프런트엔드를 배포한다. Vercel rewrite가 SPA catch-all보다 먼저 `/api/:path(.*)`를 Cloud Run으로 전달해야 한다. 이 패턴은 Django 경로 끝의 `/`까지 보존한다. SPA catch-all은 `/api`와 `/api/` 하위 경로를 제외한다. 직접 Cloud Run 도메인으로 fetch하지 않는다.
4. 운영에서 `DJANGO_DEBUG=False`, `DJANGO_ALLOWED_HOSTS`의 API 호스트, `CORS_EXTRA_ORIGINS`의 정확한 프런트엔드 origin을 확인한다. 해당 origin은 CSRF 신뢰 목록에도 사용한다. Preview나 사용자 지정 도메인도 사용할 경우 정확한 origin만 추가한다.
5. 최초 배포 후 한 번 다시 로그인한다. 실제 HTTPS 응답에서 위 쿠키 속성과 `Cache-Control`을 확인하고 탭 닫기→새 탭 재접속, 로그아웃→새로고침, 복습·북마크·메모 저장을 확인한다. 인증 관련 응답 본문과 쿠키는 로그에 남기지 않는다.

로컬 자동 검증: `DATABASE_URL=sqlite:///:memory:` 환경에서 `python manage.py test digest`, 프런트엔드 `npm test`, `npm run build`, `npm run lint`. 실제 Vercel→Cloud Run 경로와 모바일 브라우저 쿠키 전달은 배포 후 확인해야 한다. 서버 세션 정리는 운영 주기에 맞춰 `python manage.py clearsessions`로 수행할 수 있다.

구현 기준: [Django 세션 설정](https://docs.djangoproject.com/en/4.2/ref/settings/#sessions), [DRF 세션 인증과 CSRF](https://www.django-rest-framework.org/api-guide/authentication/#sessionauthentication), [Vercel 외부 rewrite](https://vercel.com/docs/routing/rewrites).

로그인 화면에서 `The string did not match the expected pattern` 같은 파싱 오류가 나면 `/api/auth/session/`의 응답 형식부터 확인한다. 2026-10-19에는 백엔드 직접 요청은 JSON이었으나 Vercel 요청은 홈페이지 HTML 200이었다. `@vercel/routing-utils`로 변환한 기존 `/api/:path*`는 끝 슬래시가 있는 경로를 매칭하지 않아 SPA로 빠졌다. 위 패턴으로 수정하고 실제 Vercel 변환기를 사용하는 회귀 테스트를 추가했다. 세션 응답은 Content-Type과 필수 필드를 검증하여 HTML·잘못된 JSON을 로그인 성공으로 취급하지 않는다. 프런트 재배포 후 반드시 같은 출처의 `/api/auth/session/`에서 JSON과 HttpOnly 쿠키가 돌아오는지 확인한다.

## 배포 (Google Cloud Run)

```bash
gcloud run deploy ssd-studyapp-api \
  --source . \
  --region asia-south1 \
  --allow-unauthenticated \
  --max-instances=2 \
  --set-env-vars DJANGO_DEBUG=False,DJANGO_ADMIN_URL=<임의 문자열>/,DJANGO_ALLOWED_HOSTS=<서비스 URL>,CORS_EXTRA_ORIGINS=<Vercel 도메인> \
  --set-secrets DJANGO_SECRET_KEY=django-secret-key:latest,DATABASE_URL=database-url:latest,OPENAI_API_KEY=openai-api-key:latest
```

민감한 값(`DJANGO_SECRET_KEY`, `DATABASE_URL`, `OPENAI_API_KEY`)은 평문 대신
Secret Manager에 저장해서 참조. 필요한 IAM 권한 (프로젝트 번호는 예시):
```bash
gcloud projects add-iam-policy-binding <project-id> \
  --member="serviceAccount:<project-number>-compute@developer.gserviceaccount.com" \
  --role="roles/cloudbuild.builds.builder"
gcloud projects add-iam-policy-binding <project-id> \
  --member="serviceAccount:<project-number>-compute@developer.gserviceaccount.com" \
  --role="roles/secretmanager.secretAccessor"
gcloud projects add-iam-policy-binding <project-id> \
  --member="serviceAccount:<project-number>-compute@developer.gserviceaccount.com" \
  --role="roles/run.admin"
gcloud iam service-accounts add-iam-policy-binding \
  <project-number>-compute@developer.gserviceaccount.com \
  --member="serviceAccount:<project-number>-compute@developer.gserviceaccount.com" \
  --role="roles/iam.serviceAccountUser"
```

**CI/CD**: Cloud Build 트리거가 `master` 브랜치 push마다 `cloudbuild.yaml`을 읽어
빌드→Artifact Registry push→Cloud Run 배포까지 자동 수행. 이후로는 로컬에서
`git push`만 하면 몇 분 뒤 자동 반영됨 (Cloud Shell에서 수동 `gcloud run deploy` 불필요).

**리전**: DB(Supabase, 뭄바이/`ap-south-1`)와 Cloud Run 리전을 맞춰서(`asia-south1`)
API 응답마다 발생하는 서버↔DB 왕복 지연을 없앰 — 처음엔 서울(`asia-northeast3`)로
배포했다가, 요청 하나당 DB 쿼리가 여러 번 나가는 구조라 지연이 누적돼 체감 속도가
크게 느렸던 것을 이 방식으로 해결함.

## 데이터 로딩 최적화 배포

- 백엔드를 먼저 배포한 뒤 프론트엔드를 배포한다. 프론트엔드는 `compact=1`로 목록을 요청하고, 카드를 열 때 새 `/api/content/{kind}/{id}/` API에서 원문·저장된 해설을 가져온다.
- `compact=1`을 생략하면 기존 응답을 유지한다. DB 마이그레이션은 필요하지 않다.
- 목록의 제목·본문은 유지하므로 기존 개념 전체 검색과 북마크 필터는 그대로 동작한다. 페이지 분할은 아직 적용하지 않았다.
- JSON 응답은 클라이언트가 지원하면 gzip으로 압축한다.
- 태그·레슨·타임라인·개념 목록·카드 상세는 브라우저 메모리에서 최대 60초 재사용한다. 새로고침하면 캐시가 비워진다. 계정별 캐시를 분리하고 로그아웃·AI 해설 생성 시 초기화한다.
- 복습 상태·용어 숙련도·북마크·메모에는 완료 응답 캐시를 적용하지 않는다.
- 운영 Cloud Run 인스턴스 수, worker/thread, DB 연결 재사용 설정은 변경하지 않았다. 실제 서버 응답 시간은 배포 후 별도로 재측정한다.

검증: 임시 SQLite DB에서 `python manage.py test digest.test_content_performance digest.test_query_performance digest.test_review_sessions digest.test_bookmarks`, 프론트엔드에서 `npm test`, `npm run build`.

## 메인 카드 요약 기준

- 기사·학습 요약과 인사이트는 `~합니다/~입니다` 설명체 존댓말을 사용한다. 기사 요약은 최대 300자, 학습 요약은 최대 350자이며, 원문의 핵심과 맥락을 남기고 세부 나열을 줄인다.
- 독립된 항목은 각각 카드로 저장한다. 제목의 `(1)`, `1)`, `①` 같은 번호는 제거하고 원문에는 보존한다. 번호 형식과 들여쓰기가 같은 원문 제목의 누락·합침을 검사하며, 들여쓴 내부 단계는 별도 카드로 요구하지 않는다.
- 원문 위치·항목 검사에 실패하면 전체 추출을 한 번 재시도한다. 분량·문체·번호 검사에 실패한 요약은 해당 항목만 한 번 재작성한다. 다시 실패하면 DB 저장 전에 중단하므로 기존 데이터는 유지된다.
- 각 카드의 상세에는 해당 항목의 원문과 심화 해설을 제공한다. 심화 해설에는 배경지식·펌웨어 관점·더 공부할 거리를 포함한다.
- 변경된 생성 규칙은 배포 후 새 수집부터 적용된다. 기존 카드를 바꾸려고 `--force`를 쓰면 카드 ID가 교체되므로 북마크 보존이 필요할 때 사용하지 않는다.

## 복습 기능 DB 적용

복습 목표와 이어하기 기능은 `0016_review_sessions` 마이그레이션으로 추가된 테이블 사용.
새 코드로 서비스를 실행하기 전에 대상 DB에 다음 명령 적용 필요.

```bash
python manage.py migrate
```

기존 용어·복습 기록은 유지. 현재 Cloud Run 컨테이너 시작 명령에는 마이그레이션이 포함되지 않으므로
배포 전 대상 DB에 별도 적용 필요.

## 개념 북마크 DB 적용

개념 북마크는 `0017_conceptbookmark` 마이그레이션으로 추가되는 계정별 저장 테이블을 사용한다.
새 백엔드 배포 전에 대상 DB에 `python manage.py migrate`를 실행한다.
Cloud Run 컨테이너 시작 시 자동 적용되지 않는다. 프론트엔드는 마이그레이션과 백엔드 배포 후 배포한다.
기존 개념과 용어 데이터는 유지되며, 계정 또는 개념을 삭제하면 해당 북마크도 삭제된다.

## Gmail 인증 복구

로컬은 `fetcher/credentials.json`과 `fetcher/token.json`을 사용하고,
GitHub Actions는 Secrets에서 인증 정보를 복원한다. 두 환경의 인증 정보는 다를 수 있다.

`deleted_client` 오류는 토큰에 연결된 OAuth 클라이언트가 삭제됐다는 뜻이다.
유효한 데스크톱 앱 OAuth 클라이언트 JSON으로 `fetcher/credentials.json`을 교체하고,
기존 `fetcher/token.json`을 다른 이름으로 옮긴 뒤 수집 명령을 실행해 다시 인증한다.
Actions에도 같은 인증을 적용하려면 `GMAIL_CREDENTIALS_JSON`과 `GMAIL_TOKEN_JSON`을 갱신한다.

토큰 만료나 철회 오류는 실행 로그와 OAuth 앱의 게시 상태를 확인하고 재인증한다.

## 기존 장애 대응 기록

| 문제 | 원인 | 해결 |
|---|---|---|
| Vite 8.x 빌드 실패 (Windows) | rolldown 네이티브 바이너리 이슈 | `vite ^5.4.11`로 고정 |
| Supabase Direct Connection 연결 안 됨 | IPv6 전용 | Transaction Pooler 주소로 전환 |
| Gemini 모델명 만료 | `gemini-2.5-flash` deprecated | `gemini-3.6-flash`로 교체 |
| Gemini 503 자주 발생 | 일시적 과부하 | 클라이언트에 `HttpRetryOptions`(20초 간격, 4회) 추가 |
| Gemini가 null 반환 시 DB 에러 | TextField는 NULL 비허용 | `_none_to_empty()`로 방어 |
| Cloud Run 컨테이너 시작 실패 | Dockerfile이 `$PORT` 대신 포트 8000 하드코딩 | `CMD exec gunicorn ... --bind 0.0.0.0:$PORT`로 수정 |
| `gcloud run deploy` 소스 업로드 권한 오류 | 최신 GCP 프로젝트는 기본 서비스 계정에 자동 권한 미부여 | `roles/cloudbuild.builds.builder` 부여 |
| 배포 시 시크릿 접근 거부 | 서비스 계정에 Secret Manager 권한 없음 | `roles/secretmanager.secretAccessor` 부여 |
| 재배포할 때마다 400 Bad Request | `--set-env-vars`가 기존 `DJANGO_ALLOWED_HOSTS` 덮어씀 | 재배포 시 항상 `DJANGO_ALLOWED_HOSTS` 포함해서 지정 |
| Cloud Build 트리거는 성공하는데 실제 배포 안 됨 | Dockerfile 자동감지 트리거는 빌드만 하고 배포 안 함 | `cloudbuild.yaml`로 build→push→deploy 3단계 명시 |
| Cloud Build "logging bucket" 오류 | 서비스 계정 지정 시 로그 저장 위치 명시 필요 | `cloudbuild.yaml`에 `options: logging: CLOUD_LOGGING_ONLY` 추가 |
| 새 다이제스트에 기사가 하나도 저장 안 됨 | 태그 기능 추가 중 들여쓰기 실수로 기사 저장 루프가 `if not created:` 블록 안에 갇힘 | 루프를 블록 밖으로 이동 |
| Gmail 토큰 7일마다 만료 | OAuth 동의 화면이 "테스트" 상태 | "프로덕션"으로 게시 (README의 자동화 설명 참고) |
| 스트릭 배지가 갱신 안 됨 | `StreakBadge`가 앱 마운트 시 한 번만 fetch, 복습 완료 이벤트를 못 받음 | `refreshKey` prop + 복습 제출 시 콜백으로 재조회 트리거 |
| 레슨의 SVG 그림 일부가 사라짐 | 레슨 본문 markdown 안에서 `<svg>...</svg>` 블록 중간에 빈 줄이 있으면, 마크다운 파서가 그 지점에서 HTML 블록을 끊어버려 이후 태그들이 `<svg>` 밖으로 떨어져 나가 렌더링 안 됨 | SVG 블록 내부에 빈 줄 절대 넣지 않기 |
| "6만~10만 회" 같은 숫자 범위 표기가 취소선으로 보임 | GFM 마크다운이 단일 `~`도 취소선(strikethrough) 문법으로 해석 | 범위 표기의 `~`는 `\~`로 이스케이프 |
| "**용어(영문)**이/가/은/는" 형태의 볼드가 안 먹고 별표가 그대로 보임 | CommonMark의 강조 닫힘 규칙상, 닫는 `**` 바로 앞이 괄호 등 구두점이면서 바로 뒤에 공백/구두점 없이 문자(조사)가 오면 우측-플랭킹 조건을 못 만족해 닫힘으로 인정 안 됨 | `)**조사` 패턴 뒤에 공백 하나 추가 (`)** 조사`) — 새 레슨 콘텐츠 작성 후 `\)\*\*[가-힣]` 정규식으로 항상 검사 |

## 날짜별 콘텐츠 달력

첫 화면의 날짜를 누르면 달력이 열리고, 날짜를 고르면 기존 `/digest/:id` 화면에서 해당 날짜의 기사·학습 콘텐츠·용어를 봅니다.
최신 화면으로는 날짜 옆의 ‘최신으로’ 링크로 돌아옵니다. 하단 타임라인 메뉴는 제거했으며 `/timeline` 경로는 기존 링크 호환을 위해 남겼습니다.
향후 채용공고는 별도 작업으로 추가하며 현재 빈 채용 메뉴나 임시 공고는 만들지 않았습니다.

- `/api/digests/dates/`는 실제 콘텐츠가 하나라도 있는 날짜의 `id`·`date`만 반환합니다. 비어 있는 다이제스트는 달력과 최신 피드에서 제외합니다.
- 용어는 `first_seen_terms`와 `mentioned_terms`를 합쳐 중복을 제거합니다. 처음 등장한 날뿐 아니라 다시 등장한 날에도 표시하며 개인 복습 상태는 요청 사용자 기준입니다.
- 월 이동은 콘텐츠가 있는 월 사이에서만 가능합니다. 날짜 목록 요청이 실패하면 재시도하고, 목록이 비어 있으면 빈 상태를 표시합니다.
- 공용 모달은 native `dialog`로 포커스를 가두고 취소 동작으로 닫으며, 닫힐 때 원래 트리거로 포커스를 돌립니다.
- 날짜 목록은 기존 읽기 캐시와 같은 60초 TTL을 사용합니다. 새 콘텐츠의 선택 가능 여부는 캐시 만료 후 다시 열 때 갱신될 수 있습니다.

이 달력 변경에는 새 DB 마이그레이션·시드가 필요하지 않습니다. 백엔드와 프런트를 함께 배포해야 새 날짜 API를 사용할 수 있습니다.
검증은 `python manage.py test digest`와 프런트의 `npm test`, `npm run build`로 수행합니다.

## 면접 준비 DB 적용

면접 준비 탭(기업별 예상 질문·답변, 모의 면접)은 `0020_interview` 마이그레이션의 계정별 테이블을 사용한다.
개인 답변이므로 공용 시드가 아니며, 다른 계정에는 보이지 않는다.

1. 대상 DB에 `python manage.py migrate`를 실행한 뒤 백엔드 → 프론트엔드 순서로 배포한다.
2. 질문 데이터는 저장소에 올리지 않는 `private/`(gitignore)의 JSON으로 관리하고, 본인 계정에만 넣는다.
   `python manage.py seed_interview private/interview_seed.json --username <아이디>`
   같은 기업·같은 질문은 내용만 갱신하며, 앱에서 직접 추가한 질문과 연습 기록·★ 표시 외 필드는 유지한다.
3. AI 면접관 피드백은 기존 `OPENAI_API_KEY`와 복습 첨삭 모델 설정(`OPENAI_REVIEW_MODEL` 또는 `OPENAI_MODEL`)을 사용한다.
