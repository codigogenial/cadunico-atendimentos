// Acesso ao banco da página "Gestão" (v4 + v5). RLS decide o escopo de cada papel.
// v5: escrita em metas, ausências e feriados SOMENTE por RPC (security definer); a escrita direta
// em `metas` foi revogada no banco. Leituras agregadas por RPC security invoker.
import { supabase, mensagemErro } from './supabase';
import { buscarTodos } from './dados';
import type {
  AlertaGestao,
  LinhaResumoEquipe,
  LinhaResumoMensal,
  AbrangenciaFeriado,
  Ausencia,
  CategoriaAusencia,
  Feriado,
  LinhaDesempenhoMeta,
  LinhaDiaDisponivel,
  LinhaRelatorio,
  RegistroAuditoria,
} from './types';
import { chaveMeta, inicioDoMes, type Indicador, type LinhaDiaria, type LinhaHoraria, type Meta } from './gestao';

export const SELECT_META = 'id, funcionario_id, mes, indicador, tipo_id, grupo, alvo, observacao, ativo, created_at, updated_at';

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

/** v5: public.desempenho_metas — meta ajustada, realizado, projeção e status (fonte única do cálculo). */
export async function buscarDesempenhoMetas(f: FiltroDesempenho): Promise<LinhaDesempenhoMeta[]> {
  return buscarTodos<LinhaDesempenhoMeta>(
    (de, ate) => supabase.rpc('desempenho_metas', params(f)).range(de, ate),
    50000,
  );
}

/** v5: public.dias_disponiveis (dia × servidor), paginado na ordem (dia, funcionario_id). */
export async function buscarDiasDisponiveis(f: FiltroDesempenho): Promise<LinhaDiaDisponivel[]> {
  return buscarTodos<LinhaDiaDisponivel>(
    (de, ate) => supabase.rpc('dias_disponiveis', params(f)).order('dia').order('funcionario_id').range(de, ate),
    200000,
  );
}

/** v5: "Precisa de atenção" — chamado UMA vez ao abrir a Gestão (sem polling). */
export async function buscarAlertas(cras: string | null): Promise<AlertaGestao[]> {
  const { data, error } = await supabase.rpc('alertas_gestao', { p_cras: cras });
  if (error) throw error;
  return (data ?? []) as AlertaGestao[];
}

/**
 * Quantidade de atendimentos COM tempo registrado no filtro (só a contagem; nenhuma linha trafega).
 * Usado no cartão "% de atendimentos com tempo registrado" (G-E3).
 */
/** v5: Relatório Mensal — agregados do mês, do mês anterior e do mesmo mês do ano anterior (11.4). */
export async function buscarResumoMensal(mes: string, cras: string | null): Promise<LinhaResumoMensal[]> {
  const { data, error } = await supabase.rpc('resumo_mensal', { p_mes: mes, p_cras: cras });
  if (error) throw error;
  return (data ?? []) as LinhaResumoMensal[];
}

/** v5: Relatório Mensal — equipe por CRAS no mês (servidores, dias, metas agregadas, correções). */
export async function buscarResumoEquipe(mes: string, cras: string | null): Promise<LinhaResumoEquipe[]> {
  const { data, error } = await supabase.rpc('resumo_mensal_equipe', { p_mes: mes, p_cras: cras });
  if (error) throw error;
  return (data ?? []) as LinhaResumoEquipe[];
}

export async function contarComTempo(f: FiltroDesempenho): Promise<number> {
  let q = supabase
    .from('atendimentos')
    .select('id', { count: 'exact', head: true })
    .gte('data', f.inicio)
    .lte('data', f.fim)
    .not('duracao_segundos', 'is', null);
  if (f.cras) q = q.eq('cras_id', f.cras);
  if (f.funcionario) q = q.eq('funcionario_id', f.funcionario);
  const { count, error } = await q;
  if (error) throw error;
  return count ?? 0;
}

/** Metas ATIVAS dos meses informados (RLS: admin todas; coordenador as do CRAS; funcionário as próprias). */
export async function listarMetas(meses: string[], funcionarioId?: string | null): Promise<Meta[]> {
  if (meses.length === 0) return [];
  let q = supabase.from('metas').select(SELECT_META).in('mes', meses.map(inicioDoMes)).eq('ativo', true);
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
  /** v5: grupo de tipos (exclusivo com tipo_id). Omitido = sem grupo. */
  grupo?: string | null;
  alvo: number;
  observacao: string | null;
}

function obs(v: string | null | undefined): string | null {
  return v?.trim() ? v.trim().slice(0, 500) : null;
}

function motivoOuNull(m: string | null | undefined): string | null {
  return m?.trim() ? m.trim() : null;
}

/** v5: cria (id null) ou altera uma meta pela RPC salvar_meta. Mês encerrado: admin informa o motivo. */
export async function salvarMeta(id: string | null, d: DadosMeta, motivo?: string | null): Promise<string> {
  const { data, error } = await supabase.rpc('salvar_meta', {
    p_id: id,
    p_funcionario: d.funcionario_id,
    p_mes: inicioDoMes(d.mes),
    p_indicador: d.indicador,
    p_tipo: d.grupo ? null : d.tipo_id,
    p_grupo: d.grupo?.trim() ? d.grupo.trim() : null,
    p_alvo: d.alvo,
    p_observacao: obs(d.observacao),
    p_motivo: motivoOuNull(motivo),
  });
  if (error) throw error;
  return typeof data === 'string' ? data : '';
}

/** v5: "excluir" = desativar (RPC excluir_meta). A linha fica no banco e no histórico. */
export async function excluirMeta(id: string, motivo?: string | null): Promise<void> {
  const { error } = await supabase.rpc('excluir_meta', { p_id: id, p_motivo: motivoOuNull(motivo) });
  if (error) throw error;
}

/** v5: várias metas novas (RPC salvar_metas_lote; até 500 por chamada, cada chamada é tudo ou nada). */
export async function salvarMetasLote(lista: DadosMeta[], motivo?: string | null): Promise<number> {
  let total = 0;
  for (let i = 0; i < lista.length; i += 500) {
    const lote = lista.slice(i, i + 500).map((d) => ({
      funcionario_id: d.funcionario_id,
      mes: inicioDoMes(d.mes),
      indicador: d.indicador,
      tipo_id: d.grupo ? null : d.tipo_id,
      grupo: d.grupo?.trim() ? d.grupo.trim() : null,
      alvo: d.alvo,
      observacao: obs(d.observacao),
    }));
    const { data, error } = await supabase.rpc('salvar_metas_lote', { p_metas: lote, p_motivo: motivoOuNull(motivo) });
    if (error) throw error;
    total += Number(data) || lote.length;
  }
  return total;
}

/**
 * Metas do mês anterior que ainda não existem no mês de destino (mesmo funcionário, indicador, tipo e grupo).
 * `permitido` filtra quem o usuário pode receber meta (ex.: coordenador não copia a própria).
 */
export function metasParaCopiar(anteriores: Meta[], atuais: Meta[], mesDestino: string, permitido: (funcionarioId: string) => boolean): DadosMeta[] {
  const existentes = new Set(atuais.filter((m) => m.ativo !== false).map(chaveMeta));
  const saida: DadosMeta[] = [];
  for (const m of anteriores) {
    if (m.ativo === false || !permitido(m.funcionario_id)) continue;
    const nova: DadosMeta = {
      funcionario_id: m.funcionario_id,
      mes: inicioDoMes(mesDestino),
      indicador: m.indicador,
      tipo_id: m.tipo_id ?? null,
      ...(m.grupo ? { grupo: m.grupo } : {}),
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

/** Histórico imutável (auditoria_gestao). RLS: admin tudo; coordenador o seu CRAS. */
export async function listarAuditoria(f: { tabela: RegistroAuditoria['tabela']; registroId?: string; mes?: string }): Promise<RegistroAuditoria[]> {
  let q = supabase
    .from('auditoria_gestao')
    .select('id, tabela, registro_id, operacao, cras_id, mes_ref, encerrado, antes, depois, motivo, autor_id, created_at')
    .eq('tabela', f.tabela);
  if (f.registroId) q = q.eq('registro_id', f.registroId);
  if (f.mes) q = q.eq('mes_ref', inicioDoMes(f.mes));
  const { data, error } = await q.order('created_at', { ascending: false }).limit(500);
  if (error) throw error;
  return (data ?? []) as RegistroAuditoria[];
}

// ---------------------------------------------------------------------------
// v5 — ausências (admin; coordenador do seu CRAS, exceto ele mesmo)
// ---------------------------------------------------------------------------

export const SELECT_AUSENCIA = 'id, funcionario_id, inicio, fim, categoria, meio_periodo, observacao, ativo, criado_por, created_at, updated_at';

/** Ausências ATIVAS que tocam o período (RLS: admin todas; coordenador as do CRAS; funcionário as próprias). */
export async function listarAusencias(inicio: string, fim: string, funcionarioId?: string | null): Promise<Ausencia[]> {
  let q = supabase.from('ausencias').select(SELECT_AUSENCIA).eq('ativo', true).lte('inicio', fim).gte('fim', inicio);
  if (funcionarioId) q = q.eq('funcionario_id', funcionarioId);
  const { data, error } = await q.order('inicio').limit(2000);
  if (error) throw error;
  return (data ?? []) as Ausencia[];
}

export interface DadosAusencia {
  funcionario_id: string;
  inicio: string;
  fim: string;
  categoria: CategoriaAusencia;
  meio_periodo: boolean;
  observacao: string | null;
}

export async function salvarAusencia(id: string | null, d: DadosAusencia, motivo?: string | null): Promise<string> {
  const { data, error } = await supabase.rpc('salvar_ausencia', {
    p_id: id,
    p_funcionario: d.funcionario_id,
    p_inicio: d.inicio,
    p_fim: d.fim,
    p_categoria: d.categoria,
    p_meio_periodo: d.meio_periodo && d.inicio === d.fim,
    p_observacao: d.categoria === 'saude' ? null : d.observacao?.trim() ? d.observacao.trim() : null,
    p_motivo: motivoOuNull(motivo),
  });
  if (error) throw error;
  return typeof data === 'string' ? data : '';
}

/** Cancelar ausência = desativar (RPC). */
export async function desativarAusencia(id: string, motivo?: string | null): Promise<void> {
  const { error } = await supabase.rpc('desativar_ausencia', { p_id: id, p_motivo: motivoOuNull(motivo) });
  if (error) throw error;
}

// ---------------------------------------------------------------------------
// v5 — feriados (admin)
// ---------------------------------------------------------------------------

export const SELECT_FERIADO = 'id, data, descricao, abrangencia, cras_id, meio_periodo, recorrente, ativo, created_at, updated_at';

export async function listarFeriados(inicio: string, fim: string): Promise<Feriado[]> {
  const { data, error } = await supabase
    .from('feriados')
    .select(SELECT_FERIADO)
    .eq('ativo', true)
    .gte('data', inicio)
    .lte('data', fim)
    .order('data')
    .limit(1000);
  if (error) throw error;
  return (data ?? []) as Feriado[];
}

export interface DadosFeriado {
  data: string;
  descricao: string;
  abrangencia: AbrangenciaFeriado;
  cras_id: string | null;
  meio_periodo: boolean;
  recorrente: boolean;
}

export async function salvarFeriado(id: number | null, d: DadosFeriado, motivo?: string | null): Promise<number> {
  const { data, error } = await supabase.rpc('salvar_feriado', {
    p_id: id,
    p_data: d.data,
    p_descricao: d.descricao.trim(),
    p_abrangencia: d.abrangencia,
    p_cras: d.cras_id,
    p_meio_periodo: d.meio_periodo,
    p_recorrente: d.recorrente,
    p_motivo: motivoOuNull(motivo),
  });
  if (error) throw error;
  return Number(data) || 0;
}

export async function desativarFeriado(id: number, motivo?: string | null): Promise<void> {
  const { error } = await supabase.rpc('desativar_feriado', { p_id: id, p_motivo: motivoOuNull(motivo) });
  if (error) throw error;
}

/** Copia os feriados recorrentes de um ano para outro; devolve quantos foram criados. */
export async function copiarFeriadosAno(origem: number, destino: number): Promise<number> {
  const { data, error } = await supabase.rpc('copiar_feriados_ano', { p_ano_origem: origem, p_ano_destino: destino });
  if (error) throw error;
  return Number(data) || 0;
}

// ---------------------------------------------------------------------------
// Mensagens de erro
// ---------------------------------------------------------------------------

const TECNICO = /row-level security|duplicate key|violates|permission denied|syntax|function .* does not exist|schema cache/i;

/**
 * Erros das RPCs da gestão em português. As mensagens das RPCs (P0001/42501/23505) já vêm em português,
 * sem dados pessoais, e explicam o motivo exato (mês encerrado, sobreposição, CID…): são repassadas.
 */
export function mensagemErroGestao(e: unknown): string {
  const err = (e ?? {}) as { code?: string; message?: string };
  const msg = (err.message ?? '').trim();
  if ((err.code === '42501' || err.code === 'P0001' || err.code === '23505') && msg && !TECNICO.test(msg)) return msg;
  if (/Could not find the function|schema cache|does not exist/i.test(msg))
    return 'O banco de dados ainda não foi atualizado para a versão 5. Avise o administrador.';
  return mensagemErro(e);
}

/**
 * Erros de metas em português. As mensagens do banco (salvar_meta / metas_antes_gravar) já vêm em português
 * e explicam o motivo exato (própria meta, outro CRAS, alvo, grupo, mês encerrado…): são repassadas.
 */
export function mensagemErroMeta(e: unknown): string {
  const err = (e ?? {}) as { code?: string; message?: string };
  const msg = (err.message ?? '').trim();
  const emPortugues = /[áéíóúãõç]|meta|perfil|indicador|observa|período|grupo|motivo|encerrado/i.test(msg) && !TECNICO.test(msg);
  if ((err.code === '42501' || err.code === 'P0001' || err.code === '23505') && msg && emPortugues) return msg;
  if (err.code === '23505' || /duplicate key|unique/i.test(msg))
    return 'Já existe uma meta deste indicador (e tipo/grupo) para este funcionário neste mês. Edite a meta existente.';
  if (err.code === '42501' || /row-level security|permission denied/i.test(msg))
    return 'Você não tem permissão para definir esta meta. Coordenadores só definem metas de pessoas do seu CRAS (e não a própria).';
  if (err.code === '23514' || /check constraint/i.test(msg))
    return 'Valor não aceito: o alvo deve ser maior que 0 e no máximo 100.000, o mês deve ser o dia 1 e a observação ter até 500 caracteres.';
  if (err.code === '23503') return 'Funcionário ou tipo de atendimento não encontrado.';
  return mensagemErroGestao(e);
}
