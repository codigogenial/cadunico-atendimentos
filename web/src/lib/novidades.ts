// Novidades (notas de versão) — ARQUITETURA.md 11.6 (M-E6/M-E7).
// Texto das versões é exibido sempre como texto puro (nunca Markdown/HTML renderizado).
import { supabase } from './supabase';
import type { Melhoria, MudancasVersao, NovidadePendente, Versao } from './types';

export const SELECT_VERSAO = 'id, numero, titulo, resumo, mudancas, publicada, publicada_em, created_at, updated_at';

export const SECOES_MUDANCAS: { chave: keyof MudancasVersao; titulo: string }[] = [
  { chave: 'funcionario', titulo: 'Para quem atende' },
  { chave: 'coordenador', titulo: 'Para a coordenação' },
  { chave: 'gestao', titulo: 'Gestão e relatórios' },
  { chave: 'atencao', titulo: 'Atenção' },
];

export const LIMITE_ITENS_MUDANCA = 30;
export const LIMITE_TEXTO_MUDANCA = 300;

/** Garante o formato {chave: string[]} vindo do banco (jsonb). */
export function normalizarMudancas(m: unknown): MudancasVersao {
  const r: MudancasVersao = {};
  if (!m || typeof m !== 'object') return r;
  for (const { chave } of SECOES_MUDANCAS) {
    const v = (m as Record<string, unknown>)[chave];
    if (Array.isArray(v)) {
      const itens = v.filter((x): x is string => typeof x === 'string' && x.trim() !== '');
      if (itens.length) r[chave] = itens;
    }
  }
  return r;
}

/** Texto do editor (um item por linha) → lista limpa. */
export function linhasParaLista(texto: string): string[] {
  return texto
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*[-*•]\s*/, '').trim())
    .filter(Boolean);
}

export interface RascunhoVersao {
  numero: string;
  titulo: string;
  resumo: string;
  mudancas: Record<keyof MudancasVersao, string>;
}

export function validarVersao(d: RascunhoVersao): string | null {
  const n = d.numero.trim().toLowerCase();
  if (!/^v[0-9]+(\.[0-9]+)?$/.test(n)) return 'Número de versão inválido (use, por exemplo, v6 ou v6.1).';
  const t = d.titulo.trim();
  if (t.length < 3 || t.length > 120) return 'O título da versão deve ter de 3 a 120 caracteres.';
  const r = d.resumo.trim();
  if (!r || r.length > 2000) return 'O resumo deve ter de 1 a 2000 caracteres.';
  for (const { chave, titulo } of SECOES_MUDANCAS) {
    const itens = linhasParaLista(d.mudancas[chave] ?? '');
    if (itens.length > LIMITE_ITENS_MUDANCA) return `"${titulo}": no máximo ${LIMITE_ITENS_MUDANCA} itens.`;
    if (itens.some((i) => i.length > LIMITE_TEXTO_MUDANCA)) return `"${titulo}": cada item deve ter até ${LIMITE_TEXTO_MUDANCA} caracteres.`;
  }
  return null;
}

export function mudancasDoRascunho(d: RascunhoVersao): MudancasVersao {
  const r: MudancasVersao = {};
  for (const { chave } of SECOES_MUDANCAS) {
    const itens = linhasParaLista(d.mudancas[chave] ?? '');
    if (itens.length) r[chave] = itens;
  }
  return r;
}

export function rascunhoDaVersao(v: Versao | null): RascunhoVersao {
  const m = normalizarMudancas(v?.mudancas);
  return {
    numero: v?.numero ?? '',
    titulo: v?.titulo ?? '',
    resumo: v?.resumo ?? '',
    mudancas: {
      funcionario: (m.funcionario ?? []).join('\n'),
      coordenador: (m.coordenador ?? []).join('\n'),
      gestao: (m.gestao ?? []).join('\n'),
      atencao: (m.atencao ?? []).join('\n'),
    },
  };
}

/** Ordena versões da mais nova para a mais antiga (v10 > v9 > v6.1 > v6). */
export function compararVersoes(a: string, b: string): number {
  const p = (s: string) => s.replace(/^v/i, '').split('.').map(Number);
  const [a1, a2 = 0] = p(a);
  const [b1, b2 = 0] = p(b);
  return b1 - a1 || b2 - a2;
}

// ---------------------------------------------------------------------------
// Dados
// ---------------------------------------------------------------------------

/** Versões visíveis (RLS: não-admin só vê publicadas). */
export async function listarVersoes(apenasPublicadas = true): Promise<Versao[]> {
  let q = supabase.from('versoes').select(SELECT_VERSAO);
  if (apenasPublicadas) q = q.eq('publicada', true);
  const { data, error } = await q.limit(500);
  if (error) throw error;
  return ((data ?? []) as Versao[]).sort((a, b) => compararVersoes(a.numero, b.numero));
}

export async function buscarVersao(numero: string): Promise<Versao | null> {
  const { data, error } = await supabase.from('versoes').select(SELECT_VERSAO).eq('numero', numero.toLowerCase()).maybeSingle();
  if (error) throw error;
  return (data as Versao) ?? null;
}

/** Melhorias entregues numa versão (roteiro é visível a todos). */
export async function melhoriasDaVersao(versaoId: number): Promise<Pick<Melhoria, 'id' | 'numero' | 'titulo' | 'area'>[]> {
  const { data, error } = await supabase.from('melhorias').select('id, numero, titulo, area').eq('versao_id', versaoId).order('numero');
  if (error) throw error;
  return (data ?? []) as Pick<Melhoria, 'id' | 'numero' | 'titulo' | 'area'>[];
}

export async function novidadesPendentes(): Promise<NovidadePendente | null> {
  const { data, error } = await supabase.rpc('novidades_pendentes');
  if (error) throw error;
  const l = (Array.isArray(data) ? data[0] : data) as NovidadePendente | undefined;
  return l ? { ...l, nao_lidas: Number(l.nao_lidas) } : null;
}

export async function marcarVersaoLida(id: number): Promise<void> {
  const { error } = await supabase.rpc('marcar_versao_lida', { p_id: id });
  if (error) throw error;
}

export async function salvarVersao(id: number | null, d: RascunhoVersao): Promise<number> {
  const { data, error } = await supabase.rpc('salvar_versao', {
    p_id: id,
    p_numero: d.numero.trim().toLowerCase(),
    p_titulo: d.titulo.trim(),
    p_resumo: d.resumo.trim(),
    p_mudancas: mudancasDoRascunho(d),
  });
  if (error) throw error;
  return Number(data);
}

export async function publicarVersao(id: number, melhorias: string[]): Promise<void> {
  const { error } = await supabase.rpc('publicar_versao', { p_id: id, p_melhorias: melhorias });
  if (error) throw error;
}
