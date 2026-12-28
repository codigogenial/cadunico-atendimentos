import { supabase } from './supabase';
import type { AtendimentoDetalhado, CampoCorrigivel, Cras, DadosAtendimento, Perfil, SolicitacaoCorrecao, TipoAtendimento, TipoCorrecao } from './types';

/** Colunas + relações usadas nas listas de atendimentos. */
export const SELECT_ATENDIMENTO =
  'id, data, funcionario_id, cras_id, nis, codigo_familiar, nome_rf, endereco, referencia, contato, observacoes, acoes_realizadas, inicio_em, fim_em, duracao_segundos, created_at, updated_at, atendimento_tipos(tipo_id, tipos_atendimento(descricao, grupo))';

export async function listarTipos(incluirInativos = false): Promise<TipoAtendimento[]> {
  let q = supabase.from('tipos_atendimento').select('id, grupo, descricao, ordem, ativo');
  if (!incluirInativos) q = q.eq('ativo', true);
  const { data, error } = await q.order('grupo').order('ordem').order('descricao');
  if (error) throw error;
  return (data ?? []) as TipoAtendimento[];
}

export async function listarCras(incluirInativos = false): Promise<Cras[]> {
  let q = supabase.from('cras').select('id, nome, ativo, created_at');
  if (!incluirInativos) q = q.eq('ativo', true);
  const { data, error } = await q.order('nome');
  if (error) throw error;
  return (data ?? []) as Cras[];
}

/** Colunas de perfis usadas no app (v3: telefone, usuario, avatar_path). */
export const SELECT_PERFIL = 'id, nome, email, cras_id, papel, ativo, created_at, telefone, usuario, avatar_path';

export async function listarPerfis(crasId?: string | null): Promise<Perfil[]> {
  let q = supabase.from('perfis').select(SELECT_PERFIL);
  if (crasId) q = q.eq('cras_id', crasId);
  const { data, error } = await q.order('nome');
  if (error) throw error;
  return (data ?? []) as Perfil[];
}

export async function obterAtendimento(id: string): Promise<AtendimentoDetalhado | null> {
  const { data, error } = await supabase.from('atendimentos').select(SELECT_ATENDIMENTO).eq('id', id).maybeSingle();
  if (error) throw error;
  return data as unknown as AtendimentoDetalhado | null;
}

/**
 * Cria ou atualiza um atendimento e sincroniza seus tipos numa ÚNICA transação
 * (RPC public.salvar_atendimento; na v2 é security definer com autorização explícita:
 * não-admin só insere, admin também atualiza).
 * Na criação NÃO envia funcionario_id/cras_id (o trigger os define pelo usuário logado).
 * Se qualquer parte falhar, nada é gravado (não existe mais "atendimento sem tipo").
 * `_tiposAnteriores` fica só por compatibilidade de assinatura: a RPC calcula a diferença.
 */
export async function salvarAtendimento(
  campos: DadosAtendimento,
  tipoIds: number[],
  idExistente: string | null,
  _tiposAnteriores: number[] = [],
): Promise<string> {
  const { data, error } = await supabase.rpc('salvar_atendimento', {
    p_id: idExistente,
    p_dados: campos,
    p_tipos: tipoIds,
  });
  if (error) throw error;
  if (typeof data !== 'string' || !data) throw new Error('Resposta inesperada do servidor ao salvar.');
  return data;
}

/** Busca paginada (PostgREST limita ~1000 linhas por requisição). */
export async function buscarTodos<T>(
  montar: (de: number, ate: number) => PromiseLike<{ data: unknown[] | null; error: unknown }>,
  limite = 20000,
): Promise<T[]> {
  const pagina = 1000;
  const todos: T[] = [];
  for (let de = 0; de < limite; de += pagina) {
    const { data, error } = await montar(de, de + pagina - 1);
    if (error) throw error;
    const lote = (data ?? []) as T[];
    todos.push(...lote);
    if (lote.length < pagina) break;
  }
  return todos;
}

export function nomesTipos(a: AtendimentoDetalhado): string[] {
  return (a.atendimento_tipos ?? [])
    .map((t) => t.tipos_atendimento?.descricao ?? `Tipo ${t.tipo_id}`)
    .sort((x, y) => x.localeCompare(y, 'pt-BR'));
}

// ---------------------------------------------------------------------------
// v2 — solicitações de correção
// ---------------------------------------------------------------------------

/** Colunas pedidas com '*' para tolerar colunas extras do backend (ex.: snapshot). */
const SELECT_SOLICITACAO = '*';

export async function solicitarCorrecao(p: {
  atendimentoId: string;
  tipo: TipoCorrecao;
  motivo: string;
  dados: Partial<Record<CampoCorrigivel, string | null>> | null;
  tipos: number[] | null;
}): Promise<string> {
  const { data, error } = await supabase.rpc('solicitar_correcao', {
    p_atendimento: p.atendimentoId,
    p_tipo: p.tipo,
    p_motivo: p.motivo,
    p_dados: p.dados,
    p_tipos: p.tipos,
  });
  if (error) throw error;
  return typeof data === 'string' ? data : '';
}

export async function cancelarCorrecao(id: string): Promise<void> {
  const { error } = await supabase.rpc('cancelar_correcao', { p_id: id });
  if (error) throw error;
}

export async function revisarCorrecao(id: string, aprovar: boolean, resposta: string | null): Promise<void> {
  const { error } = await supabase.rpc('revisar_correcao', { p_id: id, p_aprovar: aprovar, p_resposta: resposta });
  if (error) throw error;
}

/** Solicitações dos atendimentos informados (RLS decide o que o usuário enxerga), mais recentes primeiro. */
export async function solicitacoesDosAtendimentos(ids: string[]): Promise<SolicitacaoCorrecao[]> {
  if (ids.length === 0) return [];
  const { data, error } = await supabase
    .from('solicitacoes_correcao')
    .select(SELECT_SOLICITACAO)
    .in('atendimento_id', ids)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as SolicitacaoCorrecao[];
}

export async function minhasSolicitacoes(usuarioId: string, limite = 200): Promise<SolicitacaoCorrecao[]> {
  const { data, error } = await supabase
    .from('solicitacoes_correcao')
    .select(SELECT_SOLICITACAO)
    .eq('solicitante_id', usuarioId)
    .order('created_at', { ascending: false })
    .limit(limite);
  if (error) throw error;
  return (data ?? []) as SolicitacaoCorrecao[];
}

export async function listarSolicitacoes(status: string | null, limite = 300): Promise<SolicitacaoCorrecao[]> {
  let q = supabase.from('solicitacoes_correcao').select(SELECT_SOLICITACAO);
  if (status) q = q.eq('status', status);
  const { data, error } = await q.order('created_at', { ascending: status === 'pendente' }).limit(limite);
  if (error) throw error;
  return (data ?? []) as SolicitacaoCorrecao[];
}

export async function contarCorrecoesPendentes(): Promise<number> {
  const { count, error } = await supabase
    .from('solicitacoes_correcao')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'pendente');
  if (error) throw error;
  return count ?? 0;
}

/** Atendimentos por id (com funcionário e CRAS), para comparar atual × proposto. */
export async function atendimentosPorIds(ids: string[]): Promise<AtendimentoDetalhado[]> {
  const unicos = [...new Set(ids.filter(Boolean))];
  if (unicos.length === 0) return [];
  const todos: AtendimentoDetalhado[] = [];
  for (let i = 0; i < unicos.length; i += 100) {
    const { data, error } = await supabase
      .from('atendimentos')
      .select(`${SELECT_ATENDIMENTO}, perfis(nome), cras(nome)`)
      .in('id', unicos.slice(i, i + 100));
    if (error) throw error;
    todos.push(...((data ?? []) as unknown as AtendimentoDetalhado[]));
  }
  return todos;
}

export async function nomesPerfis(ids: string[]): Promise<Map<string, string>> {
  const unicos = [...new Set(ids.filter(Boolean))];
  const mapa = new Map<string, string>();
  if (unicos.length === 0) return mapa;
  const { data, error } = await supabase.from('perfis').select('id, nome').in('id', unicos);
  if (error) throw error;
  for (const p of (data ?? []) as { id: string; nome: string }[]) mapa.set(p.id, p.nome);
  return mapa;
}

/** Avisa o cabeçalho (contador de pendentes) que as solicitações mudaram. */
export const EVENTO_CORRECOES = 'apontamento:correcoes-alteradas';
export function avisarCorrecoesAlteradas(): void {
  window.dispatchEvent(new Event(EVENTO_CORRECOES));
}

/** Exclusão definitiva (somente admin; RPC excluir_atendimento — DELETE direto foi revogado). */
export async function excluirAtendimento(id: string): Promise<void> {
  const { error } = await supabase.rpc('excluir_atendimento', { p_id: id });
  if (error) throw error;
}

/** Quantidade e tempo total dos atendimentos do usuário numa data (resumo do dia). */
export async function resumoDoDia(usuarioId: string, dataISO: string): Promise<{ quantidade: number; segundos: number }> {
  const { data, error } = await supabase
    .from('atendimentos')
    .select('duracao_segundos')
    .eq('funcionario_id', usuarioId)
    .eq('data', dataISO)
    .limit(2000);
  if (error) throw error;
  const linhas = (data ?? []) as { duracao_segundos: number | null }[];
  return { quantidade: linhas.length, segundos: linhas.reduce((s, l) => s + (Number(l.duracao_segundos) || 0), 0) };
}

/** Quantidade de solicitações por status (para as pílulas de filtro do admin). */
export async function contarSolicitacoesPorStatus(): Promise<Record<string, number>> {
  const status = ['pendente', 'aprovada', 'rejeitada', 'cancelada'] as const;
  const res = await Promise.all(
    status.map((s) => supabase.from('solicitacoes_correcao').select('id', { count: 'exact', head: true }).eq('status', s)),
  );
  const saida: Record<string, number> = {};
  res.forEach((r, i) => {
    if (r.error) throw r.error;
    saida[status[i]] = r.count ?? 0;
  });
  saida[''] = Object.values(saida).reduce((a, b) => a + b, 0);
  return saida;
}

// ---------------------------------------------------------------------------
// v3 — perfil do usuário
// ---------------------------------------------------------------------------

export type CamposPerfil = Partial<Pick<Perfil, 'nome' | 'telefone' | 'usuario' | 'papel' | 'cras_id' | 'ativo'>>;

/** Atualiza o perfil (o próprio: nome/telefone/usuario; admin: todos). RLS e trigger decidem. */
export async function atualizarPerfil(uid: string, campos: CamposPerfil): Promise<void> {
  const { error } = await supabase.from('perfis').update(campos).eq('id', uid);
  if (error) throw error;
}
