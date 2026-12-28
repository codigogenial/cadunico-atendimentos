// Acesso ao banco da página "Gestão" (v4). RLS decide o escopo de cada papel.
import { supabase, mensagemErro } from './supabase';
import { buscarTodos } from './dados';
import type { LinhaRelatorio } from './types';
import { chaveMeta, inicioDoMes, type Indicador, type LinhaDiaria, type LinhaHoraria, type Meta } from './gestao';

export const SELECT_META = 'id, funcionario_id, mes, indicador, tipo_id, alvo, observacao, created_at, updated_at';

export interface FiltroDesempenho {
  inicio: string;
  fim: string;
  cras: string | null;
  funcionario: string | null;
}

function params(f: FiltroDesempenho) {
  return { p_inicio: f.inicio, p_fim: f.fim, p_cras: f.cras, p_funcionario: f.funcionario };
}

/** public.desempenho_diario, paginado (o PostgREST corta em ~1000 linhas por requisição). */
export async function buscarDesempenhoDiario(f: FiltroDesempenho): Promise<LinhaDiaria[]> {
  return buscarTodos<LinhaDiaria>(
    (de, ate) => supabase.rpc('desempenho_diario', params(f)).order('dia').order('funcionario_id').range(de, ate),
    100000,
  );
}

/** public.desempenho_horario (no máximo 7 × 24 linhas). */
export async function buscarDesempenhoHorario(f: FiltroDesempenho): Promise<LinhaHoraria[]> {
  const { data, error } = await supabase.rpc('desempenho_horario', params(f));
  if (error) throw error;
  return (data ?? []) as LinhaHoraria[];
}

/** public.relatorio_atendimentos (totais por tipo × funcionário), paginado. */
export async function buscarPorTipo(f: FiltroDesempenho): Promise<LinhaRelatorio[]> {
  return buscarTodos<LinhaRelatorio>(
    (de, ate) => supabase.rpc('relatorio_atendimentos', params(f)).order('tipo_id').order('funcionario_id').range(de, ate),
    100000,
  );
}

/** Metas dos meses informados (RLS: admin todas; coordenador as do CRAS; funcionário as próprias). */
export async function listarMetas(meses: string[], funcionarioId?: string | null): Promise<Meta[]> {
  if (meses.length === 0) return [];
  let q = supabase.from('metas').select(SELECT_META).in('mes', meses.map(inicioDoMes));
  if (funcionarioId) q = q.eq('funcionario_id', funcionarioId);
  const { data, error } = await q.order('mes').order('funcionario_id').limit(5000);
  if (error) throw error;
  return (data ?? []) as Meta[];
}

export interface DadosMeta {
  funcionario_id: string;
  mes: string;
  indicador: Indicador;
  tipo_id: number | null;
  alvo: number;
  observacao: string | null;
}

/** criado_por e updated_at são definidos por trigger: não são enviados. */
function corpo(d: DadosMeta) {
  return {
    funcionario_id: d.funcionario_id,
    mes: inicioDoMes(d.mes),
    indicador: d.indicador,
    tipo_id: d.tipo_id,
    alvo: d.alvo,
    observacao: d.observacao?.trim() ? d.observacao.trim().slice(0, 500) : null,
  };
}

export async function criarMeta(d: DadosMeta): Promise<void> {
  const { error } = await supabase.from('metas').insert(corpo(d));
  if (error) throw error;
}

/** Update/delete fora do escopo do RLS afetam 0 linhas SEM erro: tratamos como falta de permissão. */
export const ERRO_SEM_LINHAS = { code: '42501', message: 'Você não tem permissão para alterar esta meta (ou ela foi excluída).' };

export async function atualizarMeta(id: string, d: DadosMeta): Promise<void> {
  const { data, error } = await supabase.from('metas').update(corpo(d)).eq('id', id).select('id');
  if (error) throw error;
  if (!data || data.length === 0) throw ERRO_SEM_LINHAS;
}

export async function excluirMeta(id: string): Promise<void> {
  const { data, error } = await supabase.from('metas').delete().eq('id', id).select('id');
  if (error) throw error;
  if (!data || data.length === 0) throw ERRO_SEM_LINHAS;
}

export async function inserirMetas(lista: DadosMeta[]): Promise<void> {
  if (lista.length === 0) return;
  for (let i = 0; i < lista.length; i += 200) {
    const { error } = await supabase.from('metas').insert(lista.slice(i, i + 200).map(corpo));
    if (error) throw error;
  }
}

/** Altera só o alvo (e a observação) de várias metas de uma vez. */
export async function atualizarAlvo(ids: string[], alvo: number, observacao: string | null): Promise<void> {
  if (ids.length === 0) return;
  for (let i = 0; i < ids.length; i += 100) {
    const lote = ids.slice(i, i + 100);
    const { data, error } = await supabase
      .from('metas')
      .update({ alvo, observacao: observacao?.trim() ? observacao.trim().slice(0, 500) : null })
      .in('id', lote)
      .select('id');
    if (error) throw error;
    if (!data || data.length < lote.length) throw ERRO_SEM_LINHAS;
  }
}

/**
 * Metas do mês anterior que ainda não existem no mês de destino (mesmo funcionário, indicador e tipo).
 * `permitido` filtra quem o usuário pode receber meta (ex.: coordenador não copia a própria).
 */
export function metasParaCopiar(anteriores: Meta[], atuais: Meta[], mesDestino: string, permitido: (funcionarioId: string) => boolean): DadosMeta[] {
  const existentes = new Set(atuais.map(chaveMeta));
  const saida: DadosMeta[] = [];
  for (const m of anteriores) {
    if (!permitido(m.funcionario_id)) continue;
    const nova: DadosMeta = {
      funcionario_id: m.funcionario_id,
      mes: inicioDoMes(mesDestino),
      indicador: m.indicador,
      tipo_id: m.tipo_id ?? null,
      alvo: Number(m.alvo),
      observacao: m.observacao,
    };
    const k = chaveMeta(nova);
    if (existentes.has(k)) continue;
    existentes.add(k);
    saida.push(nova);
  }
  return saida;
}

/**
 * Erros de metas em português. As mensagens do banco (trigger metas_antes_gravar) já vêm em português
 * e explicam o motivo exato (própria meta, outro CRAS, alvo, observação…): são repassadas.
 */
export function mensagemErroMeta(e: unknown): string {
  const err = (e ?? {}) as { code?: string; message?: string };
  const msg = (err.message ?? '').trim();
  const emPortugues = /[áéíóúãõç]|meta|perfil|indicador|observa|período/i.test(msg) && !/row-level security|duplicate key|violates/i.test(msg);
  if ((err.code === '42501' || err.code === 'P0001' || err.code === '23505') && msg && emPortugues) return msg;
  if (err.code === '23505' || /duplicate key|unique/i.test(msg))
    return 'Já existe uma meta deste indicador (e tipo) para este funcionário neste mês. Edite a meta existente.';
  if (err.code === '42501' || /row-level security|permission denied/i.test(msg))
    return 'Você não tem permissão para definir esta meta. Coordenadores só definem metas de pessoas do seu CRAS (e não a própria).';
  if (err.code === '23514' || /check constraint/i.test(msg))
    return 'Valor não aceito: o alvo deve ser maior que 0 e no máximo 100.000, o mês deve ser o dia 1 e a observação ter até 500 caracteres.';
  if (err.code === '23503') return 'Funcionário ou tipo de atendimento não encontrado.';
  return mensagemErro(e);
}
