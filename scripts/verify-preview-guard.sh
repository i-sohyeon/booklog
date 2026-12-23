#!/usr/bin/env bash
# #19 안전장치 확인 — 가짜 DB 주소로 배포 환경별 빌드를 만들어, Preview 류 빌드에는 원격 DB 값이 들어가지 않는지 봐요.
# 실제 키 · 실제 DB 주소를 쓰지 않고, 어디에도 접속하지 않아요.   실행: npm run check:preview-guard
set -euo pipefail
FAKE="https://guardcheckfakeref.supabase.co"
OUT="$(mktemp -d)"; trap 'rm -rf "$OUT"' EXIT
status=0
check() { # 이름 기대(0=없어야 함, 1=있어야 함) 환경…
  local name=$1 want=$2; shift 2
  env -u VERCEL -u VERCEL_ENV "$@" VITE_SUPABASE_URL="$FAKE" VITE_SUPABASE_ANON_KEY=fake-anon \
    npx vite build --outDir "$OUT/$name" --emptyOutDir --logLevel error >/dev/null
  local got=0; grep -rq guardcheckfakeref "$OUT/$name" && got=1
  if [ "$got" = "$want" ]; then echo "  OK  $name (원격 DB 값 $([ "$got" = 1 ] && echo 포함 || echo 제외))"; else echo "  ✗  $name"; status=1; fi
}
echo "▶ 배포 환경별 빌드"
check preview 0 VERCEL=1 VERCEL_ENV=preview
check development 0 VERCEL=1 VERCEL_ENV=development
check vercel-unknown 0 VERCEL=1
check production 1 VERCEL=1 VERCEL_ENV=production
exit $status
