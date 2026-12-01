# 구글 로그인·계획표 연동 설정 (처음 한 번, 20분쯤)

로그인하면 폰·PC 어디서나 같은 시간표, 체크, 분량, 교재 진도, 공부 기록을 써요. 친구들도 각자 구글 계정으로 로그인하면 자기 계획만 저장돼요. Claude API 키는 계정에 올라가지 않고 기기마다 따로 넣어요.

## 1. Supabase 프로젝트 만들기
1. supabase.com 에 GitHub 계정으로 가입해요.
2. **New project** → 이름 `studyroom`, Database Password 는 아무거나 길게(메모해 두기), Region 은 **Northeast Asia (Seoul)** → Create.
3. 1~2분 기다리면 프로젝트가 만들어져요.

## 2. 저장할 표 만들기
1. 왼쪽 메뉴 **SQL Editor** → New query.
2. 이 폴더의 `setup.sql` 내용을 전부 붙여넣고 **Run**. "Success" 가 나오면 끝이에요.

## 3. 구글 로그인 열쇠 만들기 (Google Cloud)
1. console.cloud.google.com 에 구글 계정으로 들어가, 위쪽에서 **새 프로젝트** `studyroom` 을 만들어요.
2. 메뉴에서 **Google Auth Platform**(또는 API 및 서비스 → OAuth 동의 화면)으로 가서 **시작하기**:
   - 앱 이름 `명지의 공부방`, 사용자 지원 이메일은 내 메일
   - 대상(Audience) **외부(External)**, 연락처 이메일 입력 → 만들기
3. **대상(Audience)** 화면에서 **앱 게시(Publish app)** 를 눌러 '프로덕션'으로 바꿔요. (테스트 상태로 두면 등록한 테스트 사용자만 로그인돼요. 이메일·이름만 쓰는 앱이라 심사는 필요 없어요.)
4. **클라이언트(Clients)** → **클라이언트 만들기** → 유형 **웹 애플리케이션**:
   - 승인된 JavaScript 원본: `https://poury-droid.github.io`
   - 승인된 리디렉션 URI: Supabase 의 콜백 주소 (4단계 1번 화면에 나와요. 모양은 `https://프로젝트주소.supabase.co/auth/v1/callback`)
5. 만들면 나오는 **클라이언트 ID** 와 **클라이언트 보안 비밀번호** 를 복사해 둬요.

## 4. Supabase 에 구글 로그인 켜기
1. Supabase → **Authentication** → **Sign In / Providers** → **Google** → Enable.
2. 여기 보이는 **Callback URL** 을 3-4단계 리디렉션 URI 에 넣었는지 확인해요.
3. 클라이언트 ID, 보안 비밀번호를 붙여넣고 **Save**.
4. **Authentication → URL Configuration**:
   - Site URL: `https://poury-droid.github.io/studyroom/`
   - Redirect URLs 에도 `https://poury-droid.github.io/studyroom/` 추가 → Save

## 5. 앱에 주소와 공개 키 넣기
1. Supabase → **Project Settings → API**(또는 Data API / API Keys) 에서
   - **Project URL** (예: `https://abcdefghijk.supabase.co`)
   - **anon public** 키 또는 **publishable** 키 (`eyJ...` 또는 `sb_publishable_...`)
   를 복사해요. **service_role / secret 키는 절대 넣지 마세요.**
2. `config.js` 의 따옴표 안에 두 값을 넣어요. GitHub 저장소에서 config.js 를 누르고 연필(✎) 버튼으로 바로 고친 뒤 Commit 해도 돼요.

## 6. 확인
1. 2~3분 뒤 PC 에서 사이트를 Ctrl + Shift + R 로 새로고침 → 입장 화면의 **구글로 로그인** → 내 계정 선택.
2. "○○ 님으로 로그인됨" 이 나오고, 방 안 위쪽에 **☁ 내 계정에 저장됨** 이 보이면 성공이에요.
3. 폰에서도 같은 구글 계정으로 로그인하면 PC 의 계획표가 그대로 나와요.

## 문제가 생기면
- **로그인 창에서 오류 (redirect_uri_mismatch):** 3-4단계 리디렉션 URI 가 Supabase Callback URL 과 글자 하나까지 같은지 확인.
- **로그인 후 다시 입장 화면으로만 와요:** 4-4단계 Site URL / Redirect URLs 확인.
- **"저장 실패":** 2단계 setup.sql 을 Run 했는지 확인.
- 아이폰에 설치한 앱에서는 로그인 창이 사파리로 열릴 수 있어요. 사파리에서 한 번 로그인한 뒤 앱을 다시 열면 돼요.
