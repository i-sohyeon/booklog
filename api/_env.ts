/**
 * 서버 함수용 키 읽기 — Vercel 운영(production)과 로컬에서만 외부 API 키를 써요 (#19 안전장치).
 * Preview · Development 배포에서는 키가 설정돼 있어도 없는 것으로 보고(503 not_configured),
 * 앱은 샘플 도서 · 샘플 영상으로 대신 보여줍니다. 운영 키 사용량을 미리보기와 나눠 쓰지 않기 위해서예요.
 */
export function serverKey(name: 'KAKAO_REST_KEY' | 'YOUTUBE_API_KEY'): string | undefined {
  const env = process.env.VERCEL_ENV;
  if (process.env.VERCEL && env !== 'production') return undefined;
  return process.env[name] || undefined;
}
