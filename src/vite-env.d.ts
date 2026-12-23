/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
  /** 원격 DB 를 허용할 추가 주소(쉼표 구분, Production 환경 변수에만) — 사용자 도메인 연결 시 */
  readonly VITE_SUPABASE_ALLOWED_HOSTS?: string;
}

/** 빌드한 배포 환경 (vite.config.ts) */
declare const __BOOKLOG_DEPLOY_ENV__: 'production' | 'preview' | 'development' | 'local';

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
