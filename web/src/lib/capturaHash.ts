// Este módulo DEVE ser o primeiro import de main.tsx: captura o fragmento da URL
// (#access_token=...&type=recovery ou #error=...) antes que o supabase-js o processe e limpe.

export interface RetornoAuth {
  recuperacao: boolean;
  erro: string | null;
  temTokens: boolean;
}

function ler(): RetornoAuth {
  const hash = typeof window !== 'undefined' ? window.location.hash.replace(/^#/, '') : '';
  // Rotas do HashRouter começam com '/', retornos do Supabase não.
  if (!hash || hash.startsWith('/')) return { recuperacao: false, erro: null, temTokens: false };
  const p = new URLSearchParams(hash);
  const temTokens = p.has('access_token');
  const erroDesc = p.get('error_description') || p.get('error');
  return {
    recuperacao: p.get('type') === 'recovery',
    erro: erroDesc ? traduzirErroLink(p.get('error_code'), erroDesc) : null,
    temTokens,
  };
}

function traduzirErroLink(codigo: string | null, _desc: string): string {
  if (codigo === 'otp_expired') return 'O link do e-mail expirou ou já foi usado. Solicite um novo.';
  return 'Não foi possível validar o link recebido por e-mail. Solicite um novo.';
}

export const retornoAuth: RetornoAuth = ler();
