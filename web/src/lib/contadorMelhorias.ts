// Contador do menu "Melhorias" (11.6): nao_lidas + recebidas, consultado no login e a cada troca de rota
// com cache de 60 s — sem polling contínuo. Módulo pequeno separado para não pesar o pacote principal.
import { supabase } from './supabase';

export const EVENTO_CONTADOR_MELHORIAS = 'melhorias:contador';
export const CACHE_CONTADOR_MS = 60000;

let cache: { valor: number; em: number } | null = null;

export function invalidarContador(): void {
  cache = null;
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(EVENTO_CONTADOR_MELHORIAS));
}

/** nao_lidas + recebidas (recebidas só conta para o admin). Usa cache de 60 s; falha ⇒ 0. */
export async function obterContador(agora = Date.now()): Promise<number> {
  if (cache && agora - cache.em < CACHE_CONTADOR_MS) return cache.valor;
  try {
    const { data, error } = await supabase.rpc('contador_melhorias');
    if (error) throw error;
    const l = (Array.isArray(data) ? data[0] : data) as { nao_lidas?: number | string; recebidas?: number | string } | undefined;
    const valor = Number(l?.nao_lidas ?? 0) + Number(l?.recebidas ?? 0);
    cache = { valor: Number.isFinite(valor) ? valor : 0, em: agora };
    return cache.valor;
  } catch {
    return 0;
  }
}

/** Só para testes. */
export function _zerarCacheContador(): void {
  cache = null;
}
