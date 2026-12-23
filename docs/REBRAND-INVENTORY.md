# 서비스명 · 브랜드 변경 대상 목록 (조사)

> 상태: **조사만 · 변경 없음** (UI/UX 2단계 #63). 새 이름은 아직 정하지 않았어요.
> 현재 서비스명 · 로고 · 도메인 · 저장소명은 그대로 두고, 바꿀 때 필요한 범위와 방법만 정리했어요.
> 조사 기준: main(6edc75d) + 2단계 브랜치, 2026-12-23.

## 1. 바꿔야 하는 곳 — 사용자에게 보이는 이름 · 문구

| 구분 | 위치 | 현재 값 |
|---|---|---|
| 페이지 제목 | `index.html` `<title>` | BookLog · 북로그 |
| 설명 · 슬로건 | `index.html` `meta description` | 북로그 — 나의 독서 생활을 기록하고, 함께 나누는 공간 |
| 공유 미리보기 | `index.html` `og:site_name` · `og:title` · `og:description` · `og:image:alt` · `twitter:*` | BookLog · 북로그 / 같은 슬로건 |
| 공유 이미지 | `public/og-image.png` (1200×630) | 로고 · 이름이 그림에 들어 있음 |
| 홈 화면 앱 | `public/manifest.webmanifest` `name` · `short_name` · `description` | BookLog · 북로그 / 북로그 |
| iOS 홈 화면 | `index.html` `apple-mobile-web-app-title` | 북로그 |
| 스플래시 | `index.html` `#splash` (인라인 SVG 마크 + `Book<span>Log</span>` + 슬로건 "나의 독서 생활을 기록하는 곳") | |
| 스플래시 이미지 | `public/splash/*.png` (11개 기종) | 이름이 그림에 들어 있음 — 다시 만들어야 함 |
| 아이콘 | `public/favicon.svg`, `public/apple-touch-icon.png`, `public/icons/*.png` (4개) | B 마크 |
| 로고 | `src/components/layout/Logo.tsx` (SVG 마크 + 글자 `Book` `Log`, `aria-label="BookLog 홈"`) | |
| 오프라인 화면 | `public/offline.html` `<title>` | 연결이 끊겼어요 · 북로그 |
| 소개 페이지 | `public/landing.html` (15곳), `public/landing/*.jpg` 화면 사진 | |
| 화면 문구 | `InstallGuide.tsx`(4곳 "북로그"), `SignupPage.tsx`(1), `MyPage.tsx`(2 "BookLog"), `RelayRoomPage.tsx`(초대 공유 문구 1) | |
| 디자인 가이드 | `DesignGuidePage.tsx`(4곳, 개발용 화면) | |
| 문서 | `README.md`, `docs/*.md`, 토큰 파일 머리말 | |

## 2. 브랜드 컬러 · 시각 요소
| 요소 | 위치 |
|---|---|
| 보라 스케일 | `src/styles/tokens.scss` `--plum-*` (역할 토큰이 이것을 가리킴 → 값만 바꾸면 전체 반영) |
| 로고 마크 색 | `Logo.tsx` (`--plum-700`, `--paper-50`, `--ochre-400`), `favicon.svg`, 아이콘 PNG |
| 스플래시 배경 | `index.html` `#splash { background: #5b2590 }`, 마크 SVG 안의 색 |
| 앱 색 | `manifest.webmanifest` `background_color` `#5B2590`, `theme_color` `#F7F7F8`, `index.html` `theme-color` |
| 표지 팔레트 | `BookCover` · `BookSpine` (브랜드와 별개, 그대로 둬도 됨) |

## 3. 바꾸면 안 되는 곳 — 기능에 쓰이는 이름 (그대로 유지)
| 이름 | 위치 | 바꾸면 생기는 일 |
|---|---|---|
| `booklog:*` 저장 키 10개 (`library`, `social`, `covers`, `book-cache`, `cover-colors`, `library-owner`, `last-sync`, `remember-login`, `install-banner-dismissed`, `stale-reload-at`) | `src/store/*`, `src/services/*`, `src/lib/*` | **사용자 기록이 사라진 것처럼 보임** (로컬 서재 · 소셜 데이터) |
| `__booklog_probe__` | `src/lib/supabase.ts` | 저장소 사용 가능 확인용, 영향 적지만 바꿀 이유 없음 |
| 서비스 워커 캐시 이름 `booklog-pages/assets/media-*` | `public/sw.js` | 바꾸면 모든 사용자 캐시가 한 번 비워짐 (기능 문제는 없지만 이름 변경과 무관하게 유지) |
| 테스트 계정 이메일 `@booklog.test` | `src/config/demoAccounts.ts`, `supabase/demo_seed.sql`, `scripts/gen-demo-seed.ts` | 인증 계정과 연결 — 바꾸면 로그인 안 됨 |
| 패키지 · 빌드 이름 `booklog`, `booklog-api-routes` | `package.json`, `vite.config.ts` | 사용자에게 안 보임 |
| 도메인 `booklog-azure.vercel.app` | `index.html` `og:url` · `og:image`, Vercel 설정 | 도메인을 바꿀 때만 함께 (인증 리다이렉트 설정도 같이 바꿔야 함) |
| 저장소 이름 `i-sohyeon/booklog` | GitHub · Vercel 연결 | 바꾸지 않음 |
| DB 주석 `-- BookLog —` | `supabase/schema.sql`, `migrations/*.sql` | 주석일 뿐, 바꿀 필요 없음 (DB 변경 금지) |

## 4. 한 번에 바꿀 수 있게 하는 구조 (제안 — 9차 '브랜드 리뉴얼' 때 구현)
1. `src/config/brand.ts` 한 파일에 `name`, `shortName`, `wordmark`, `slogan`, `shareSuffix` 를 두고 화면 문구 · 로고 `aria-label` · 공유 문구가 이것을 읽게 해요.
2. `index.html` 과 `manifest.webmanifest` 의 이름 · 슬로건은 Vite 빌드 때 `brand.ts`(또는 `VITE_BRAND_*` 환경 변수)에서 채워 넣는 작은 플러그인으로 바꿔요. `offline.html` · `landing.html` 도 같은 방식.
3. 브랜드 색은 이미 토큰 한 곳(`--plum-*` → 역할 토큰)이라 값만 바꾸면 돼요. 로고 마크는 `Logo.tsx` 의 SVG 를 컴포넌트 하나로 유지하고 `favicon.svg` 와 같은 원본에서 만들어요.
4. 이미지(아이콘 · 스플래시 · 공유 이미지)는 원본 SVG 하나에서 생성하는 스크립트를 두면 이름 · 색을 바꿀 때 다시 만들기 쉬워요.
5. 기능용 이름(3번 표)은 바꾸지 않아요. 이름을 꼭 바꿔야 한다면 옛 키를 읽어 새 키로 옮기는 이전 코드와 함께 별도 승인.

예상 수정 범위(새 이름이 정해진 뒤): 코드 약 10개 파일 + 이미지 약 20개 + 문서. DB · 인증 설정 변경 없음 (도메인을 바꾸지 않는 경우).
