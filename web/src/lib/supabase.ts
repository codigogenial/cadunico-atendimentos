import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? '';
const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ?? '';

function urlValida(u: string): boolean {
  try {
    const p = new URL(u);
    return p.protocol === 'https:' || p.hostname === 'localhost' || p.hostname === '127.0.0.1';
  } catch {
    return false;
  }
}

/** true quando as variáveis de ambiente do Supabase estão presentes e válidas. */
export const supabaseConfigurado = urlValida(url) && anonKey.length > 0;

/**
 * Cliente Supabase (usa apenas a chave anon/publishable; a segurança está no RLS).
 * Quando a configuração está ausente o app mostra a tela "configuração ausente" e
 * nunca acessa este objeto.
 */
export const supabase: SupabaseClient = supabaseConfigurado
  ? createClient(url, anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: 'implicit',
      },
    })
  : (null as unknown as SupabaseClient);

/** Traduz mensagens de erro comuns do Supabase/PostgREST para português. */
export function mensagemErro(err: unknown): string {
  const e = (err ?? {}) as { message?: string; code?: string; status?: number };
  const msg = e.message ?? '';
  if (/Invalid login credentials/i.test(msg)) return 'E-mail ou senha inválidos.';
  if (/Email not confirmed/i.test(msg)) return 'E-mail ainda não confirmado.';
  if (/Failed to fetch|NetworkError|Load failed/i.test(msg))
    return 'Sem conexão com o servidor. Verifique a internet e tente novamente.';
  if (/rate limit|too many/i.test(msg)) return 'Muitas tentativas. Aguarde alguns minutos e tente novamente.';
  if (/should be different from the old password/i.test(msg)) return 'A nova senha deve ser diferente da atual.';
  if (/Password should be at least/i.test(msg)) return 'A senha não atende ao tamanho mínimo exigido.';
  if (/Password should contain|weak.?password/i.test(msg) || e.code === 'weak_password')
    return 'A senha é fraca demais para as regras do sistema: misture letras maiúsculas, minúsculas, números e símbolos.';
  if (e.code === 'same_password') return 'A nova senha deve ser diferente da atual.';
  if (/JWT expired|session.*(missing|expired)/i.test(msg)) return 'Sua sessão expirou. Entre novamente.';
  if (e.code === '42501' || /row-level security|permission denied/i.test(msg))
    return 'Você não tem permissão para esta operação.';
  if (e.code === '23505') return 'Já existe um registro com esse valor.';
  if (e.code === '23503') return 'Operação não permitida: o registro está vinculado a outros dados.';
  if (e.code === '23514') return 'Algum valor informado não é aceito pelo sistema.';
  if (e.code === 'P0001' && msg) return msg; // mensagens de RAISE EXCEPTION dos triggers
  return msg ? `Erro: ${msg}` : 'Ocorreu um erro inesperado. Tente novamente.';
}
