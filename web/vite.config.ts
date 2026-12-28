/// <reference types="vitest/config" />
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const CSP_META = /<meta\s+http-equiv="Content-Security-Policy"[\s\S]*?\/>\s*/i;

/**
 * A CSP de index.html é aplicada no build (produção). No `npm run dev` o Vite injeta
 * scripts/estilos inline (HMR, React Refresh) que a CSP bloquearia, então a meta é
 * removida APENAS no servidor de desenvolvimento.
 */
function cspSomenteEmProducao(): Plugin {
  return {
    name: 'csp-somente-em-producao',
    apply: 'serve',
    transformIndexHtml(html) {
      return html.replace(CSP_META, '');
    },
  };
}

/**
 * No build, troca o curinga `*.supabase.co` (connect-src e img-src) pela origem EXATA do projeto
 * (VITE_SUPABASE_URL). Assim, mesmo que algum script malicioso rodasse na página, ele não
 * conseguiria enviar dados para outro projeto Supabase controlado por um atacante.
 * Sem a variável (ex.: build de teste), mantém o curinga.
 */
function cspOrigemExata(supabaseUrl: string | undefined): Plugin {
  return {
    name: 'csp-origem-exata-supabase',
    apply: 'build',
    transformIndexHtml(html) {
      let origem: URL;
      try {
        origem = new URL((supabaseUrl ?? '').trim());
      } catch {
        return html;
      }
      if (origem.protocol !== 'https:') return html;
      const https = origem.origin;
      const wss = `wss://${origem.host}`;
      return html.replace(CSP_META, (meta) =>
        // replaceAll: o curinga aparece em connect-src e em img-src (fotos de perfil por URL assinada).
        meta.replaceAll('https://*.supabase.co', https).replaceAll('wss://*.supabase.co', wss),
      );
    },
  };
}

// base './' permite servir em qualquer subcaminho (GitHub Pages: /<repo>/)
export default defineConfig(({ mode }) => {
  // loadEnv lê .env* e também as variáveis VITE_* do ambiente (secrets do GitHub Actions).
  const env = loadEnv(mode, '.', 'VITE_');
  return {
    base: './',
    plugins: [react(), cspSomenteEmProducao(), cspOrigemExata(env.VITE_SUPABASE_URL)],
    build: {
      sourcemap: false,
      chunkSizeWarningLimit: 600, // supabase-js + react no chunk principal
    },
    test: {
      environment: 'node',
      include: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'tests/**/*.test.ts'],
    },
  };
});
