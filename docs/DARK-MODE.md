# 다크모드 설계 (초안)

> 상태: **구조만 준비 · 구현 전** (UI/UX 2단계 #63, 결정 #46).
> 실제 적용은 전체 화면 UI 정리가 끝난 뒤 별도 승인을 받아 진행해요. 후속 이슈는 #46 에 연결돼 있어요.

## 1. 원칙
- 보라 브랜드는 그대로, **밤에 보는 같은 BookLog**. 화면 구조 · 위계 · 간격은 바꾸지 않아요.
- 컴포넌트는 손대지 않고 **역할(semantic) 토큰 값만 테마별로 바꿔요**. 그래서 2단계에서 페이지 · 컴포넌트의 직접 색(HEX)과 원시 팔레트 사용을 역할 토큰으로 바꿨어요 ([DESIGN_SYSTEM.md](./DESIGN_SYSTEM.md) "토큰 구조").
- 생성형 표지 · 책등 · 로고는 그림이라 테마와 관계없이 같아요. 다크에서는 표지 그림자만 조금 진하게.
- 명암비 기준은 라이트와 같아요: 글자 4.5:1, 큰 글자 3:1, 입력 경계 3:1.

## 2. 적용 방식 (구현 시)
```scss
// tokens.scss — 라이트 값은 :root 그대로
:root { color-scheme: light; /* 지금 값 */ }

// 사용자가 '다크'를 고르면
:root[data-theme='dark'] { color-scheme: dark; /* 아래 표의 다크 값 */ }

// '시스템 설정 따름'(기본)일 때
@media (prefers-color-scheme: dark) {
  :root:not([data-theme='light']) { color-scheme: dark; /* 다크 값 */ }
}
```
- 선택지: **시스템 설정 따름(기본) / 라이트 / 다크** — 설정 화면에 3칸 세그먼트
- 저장: `localStorage` 의 새 키 `booklog:theme` (`system` | `light` | `dark`). 기존 저장 키 · DB 는 건드리지 않아요. 로그인 계정 간 동기화는 하지 않는 것으로 시작(필요하면 별도 이슈)
- 깜빡임 방지: `index.html` `<head>` 의 작은 인라인 스크립트가 첫 그림 전에 `data-theme` 를 붙여요
- `<meta name="theme-color">` 를 라이트 `#F7F7F8` / 다크 배경색 두 개로 (`media="(prefers-color-scheme: dark)"`), 선택 변경 시 스크립트가 갱신
- 스플래시(index.html)는 보라 배경이라 그대로

## 3. 다크 팔레트 초안
배경은 살짝 보라 기가 도는 중립 회색, 보라 액션은 한 단계 밝게(어두운 배경에서 9.9:1 → 6.7:1 로 충분하고 눈부심 적음).

| 역할 토큰 | 라이트 (현재) | 다크 (초안) | 다크 명암비 |
|---|---|---|---|
| `--color-bg` | `#F7F7F8` | `#141317` | — |
| `--color-surface` | `#FFFFFF` | `#1D1C21` | — |
| `--color-surface-sunken` | `#F0F0F2` | `#0F0E12` | — |
| `--color-surface-muted` | `#E4E4E7` | `#2A2930` | — |
| `--color-surface-brand` | `#2C1246` | `#24123A` | — |
| `--color-border` | `#E4E4E7` | `#2E2D34` | 장식용 |
| `--color-border-strong` | `#D4D4D8` | `#3F3E46` | 장식용 |
| `--color-border-input` | `#8A8A94` | `#77767F` | 3.78:1 (surface) |
| `--color-text` | `#18181B` | `#F2F1F4` | 15.05:1 |
| `--color-text-secondary` | `#52525B` | `#C7C6CE` | 10.0:1 |
| `--color-text-tertiary` | `#696970` | `#A3A2AB` | 6.7:1 |
| `--color-text-disabled` | `#A1A1AA` | `#6E6D76` | 3.32:1 (비활성, 기준 예외) |
| `--color-primary` (버튼 면) | `#5B2590` | `#B48AE0` | 글자 `#1B0F29` 와 6.67:1 |
| `--color-on-primary` | `#FFFFFF` | `#1B0F29` | — |
| `--color-text-brand` | `#5B2590` | `#C9A6F0` | 8.22:1 |
| `--color-primary-subtle` | `#F7F2FB` | `#2C1F3D` | 브랜드 글자 7.44:1 |
| `--color-focus` | `#7833BA` | `#C09DDF` | 8.04:1 (bg) |
| `--color-danger` | `#B2462A` | `#F0896B` | 6.85:1 |
| `--color-success` | `#3F7350` | `#86B995` | 7.57:1 |
| `--color-accent` (별점) | `#E3A94B` | `#E3A94B` | 8.1:1 |
| `--status-want` / `-bg` | `#8A5300` / `#FAEFD9` | `#E9B968` / `#3A2C12` | 7.49:1 |
| `--status-reading` / `-bg` | `#6629A3` / `#F7F2FB` | `#C9A6F0` / `#2C1F3D` | 7.44:1 |
| `--status-done` / `-bg` | `#3F7350` / `#E3EFE5` | `#86B995` / `#1F3226` | 6.09:1 |
| `--color-scrim` | 검정 42% | 검정 60% | — |
| `--tint-*` (표지 옆 배경) | 옅은 파스텔 | 같은 색상 8% 정도의 어두운 면 | 구현 때 확정 |
| `--shadow-*` | 검정 4~12% | 검정 30~50% + 테두리로 구분 | — |

명암비는 표의 배경(대부분 `--color-surface`)에 대해 계산했어요. 구현 때 axe-core 와 수동 점검으로 다시 확인합니다.

## 4. 구현 순서 (후속 이슈)
1. 남은 직접 색 정리 (릴레이 · 영상 레일 — 해당 작업 반영 후)
2. `[data-theme='dark']` 값 추가 + 깜빡임 방지 스크립트 + theme-color
3. 설정 화면 '화면 모드' 선택 (시스템 / 라이트 / 다크) + 저장
4. 화면별 점검: 표지 · 그림자 · 사진 · 차트 · 시트 · 토스트 · 스켈레톤
5. 8개 폭 × 두 테마 스크린샷 비교, axe 명암비 0건

## 5. 하지 않는 것
- 다크 전용 레이아웃 · 다른 브랜드 색
- DB 에 테마 저장 (필요하면 별도 승인)
