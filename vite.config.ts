import { fileURLToPath, URL } from 'node:url';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/** 로컬 개발에서 Vercel 서버 함수(/api/*.ts)를 그대로 실행 */
function apiRoutes(): Plugin {
  return {
    name: 'booklog-api-routes',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const m = req.url?.match(/^\/api\/([a-z-]+)(?:[?#]|$)/);
        if (!m) return next();
        try {
          const mod = (await server.ssrLoadModule(`/api/${m[1]}.ts`)) as { GET?: (r: Request) => Promise<Response> };
          if (!mod.GET) return next();
          const response = await mod.GET(new Request(`http://localhost${req.originalUrl ?? req.url}`));
          res.statusCode = response.status;
          response.headers.forEach((v, k) => res.setHeader(k, v));
          res.end(await response.text());
        } catch (e) {
          res.statusCode = 500;
          res.end(JSON.stringify({ error: String(e) }));
        }
      });
    },
  };
}

/**
 * 배포 환경 안전장치 (#19 무료 대안) — Vercel 운영(production) 빌드에서만 원격 DB(Supabase) 값을 화면 코드에 넣어요.
 * Preview · Development 빌드는 Vercel 환경 변수에 값이 있어도 비워서 **샘플 데이터(Mock) 모드**로만 동작합니다.
 * Vercel 밖(로컬)에서는 .env.local 값을 그대로 써요. 런타임 2차 확인은 src/lib/supabase.ts.
 */
export function deployEnv(): 'production' | 'preview' | 'development' | 'local' {
  if (!process.env.VERCEL) return 'local';
  const v = process.env.VERCEL_ENV;
  // Vercel 위인데 환경 이름을 알 수 없으면 운영이 아닌 것으로 (닫힌 쪽으로 실패)
  return v === 'production' ? 'production' : v === 'development' ? 'development' : 'preview';
}

export default defineConfig(({ mode }) => {
  const target = deployEnv();
  const remoteDb = target === 'production' || target === 'local';
  if (!remoteDb) {
    for (const k of ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY']) process.env[k] = '';
    console.log(`[booklog] 배포 환경: ${target} → 원격 DB 연결 값 제외 (샘플 데이터 모드)`);
  } else if (target === 'production') {
    console.log('[booklog] 배포 환경: production → 원격 DB 사용');
  }
  // 서버 전용 키(VITE_ 접두사 없음)를 로컬 서버 함수에서만 쓰도록 process.env 로
  const env = loadEnv(mode, process.cwd(), '');
  for (const k of ['KAKAO_REST_KEY', 'YOUTUBE_API_KEY']) if (env[k]) process.env[k] = env[k];
  const supabaseUrl = remoteDb ? (env.VITE_SUPABASE_URL ?? '') : '';
  const supabaseKey = remoteDb ? (env.VITE_SUPABASE_ANON_KEY ?? '') : '';
  return {
  plugins: [react(), apiRoutes()],
  define: {
    // .env.local 파일 값까지 확실히 덮어쓰기 (Preview 에서는 빈 값)
    'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(supabaseUrl),
    'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify(supabaseKey),
    __BOOKLOG_DEPLOY_ENV__: JSON.stringify(target),
  },
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  css: {
    preprocessorOptions: {
      scss: {
        // 모든 SCSS 모듈에서 토큰/믹스인을 바로 사용
        additionalData: `@use "@/styles/abstracts" as *;\n`,
      },
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom', 'react-router'],
          supabase: ['@supabase/supabase-js'],
        },
      },
    },
  },
  server: { port: 5180 },
  };
});
