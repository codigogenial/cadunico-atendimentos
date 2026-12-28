// Melhorias (solicitações da equipe), roteiro e linha do tempo — ARQUITETURA.md 11.6 (M-E1..M-E7).
// Toda escrita passa por RPC (security definer); leituras dependem da RLS. Texto livre é SEMPRE exibido como
// texto puro (nunca Markdown/HTML renderizado); exportações usam lib/csv.ts (anti-fórmula).
import { gerarCSV } from './csv';
import { formatarData } from './datas';
import { invalidarContador } from './contadorMelhorias';
import { mensagemErro, supabase } from './supabase';
import type {
  AlcanceMelhoria,
  AreaMelhoria,
  EstadoMelhoria,
  EventoMelhoria,
  Melhoria,
  Prioridade,
  TipoMelhoria,
} from './types';

// ---------------------------------------------------------------------------
// Rótulos
// ---------------------------------------------------------------------------

export const ROTULO_ESTADO: Record<EstadoMelhoria, string> = {
  recebida: 'Recebida',
  aguardando_informacao: 'Aguardando informação',
  em_analise: 'Em análise',
  planejada: 'Planejada',
  em_desenvolvimento: 'Em desenvolvimento',
  em_testes: 'Em testes',
  entregue: 'Entregue',
  recusada: 'Recusada',
  duplicada: 'Duplicada',
};

export const ROTULO_TIPO_MELHORIA: Record<TipoMelhoria, string> = {
  problema: 'Problema (algo não funciona)',
  melhoria: 'Melhoria de algo que existe',
  nova_funcao: 'Nova função',
  relatorio: 'Relatório / número',
  duvida: 'Dúvida',
};

export const ROTULO_AREA: Record<AreaMelhoria, string> = {
  novo_atendimento: 'Novo atendimento',
  meus_atendimentos: 'Meus atendimentos',
  correcoes: 'Correções',
  painel: 'Painel',
  gestao: 'Gestão',
  administracao: 'Administração',
  perfil: 'Meu perfil',
  melhorias: 'Melhorias e novidades',
  outra: 'Outra',
};

export const ROTULO_ALCANCE: Record<AlcanceMelhoria, string> = {
  so_eu: 'Só eu',
  meu_cras: 'Meu CRAS',
  todos: 'Todos os CRAS',
};

export const ROTULO_PRIORIDADE: Record<Prioridade, string> = {
  baixa: 'Baixa',
  media: 'Média',
  alta: 'Alta',
  urgente: 'Urgente',
};

export const ORDEM_PRIORIDADE: Record<Prioridade, number> = { urgente: 0, alta: 1, media: 2, baixa: 3 };

/** Estados que aparecem no roteiro (visíveis a todos — DECISOES Q5). */
export const ESTADOS_ROTEIRO: EstadoMelhoria[] = ['planejada', 'em_desenvolvimento', 'em_testes', 'entregue'];

export const AVISO_DADOS_PESSOAIS = 'Não escreva nome, NIS, CPF ou endereço de famílias.';

// ---------------------------------------------------------------------------
// Máquina de estados (espelho da validação de mudar_estado_melhoria)
// ---------------------------------------------------------------------------

export const TRANSICOES: Record<EstadoMelhoria, EstadoMelhoria[]> = {
  recebida: ['aguardando_informacao', 'em_analise', 'planejada', 'recusada', 'duplicada'],
  aguardando_informacao: ['em_analise', 'planejada', 'recusada', 'duplicada'],
  em_analise: ['aguardando_informacao', 'planejada', 'recusada', 'duplicada'],
  planejada: ['em_desenvolvimento', 'em_analise', 'recusada'],
  em_desenvolvimento: ['em_testes', 'planejada'],
  // em_testes → entregue acontece ao publicar uma versão (Administração → Versões).
  em_testes: ['em_desenvolvimento'],
  entregue: ['em_analise'],
  recusada: ['em_analise'],
  duplicada: ['em_analise'],
};

export interface Exigencias {
  comentario: boolean;
  previsao: boolean;
  prioridade: boolean;
  comoTestar: boolean;
  duplicadaDe: boolean;
  /** Rótulo do campo de comentário quando obrigatório. */
  rotuloComentario: string;
}

export function exigenciasTransicao(para: EstadoMelhoria): Exigencias {
  return {
    comentario: para === 'aguardando_informacao' || para === 'recusada',
    previsao: para === 'planejada',
    prioridade: para === 'planejada',
    comoTestar: para === 'em_testes',
    duplicadaDe: para === 'duplicada',
    rotuloComentario:
      para === 'aguardando_informacao' ? 'Pergunta ao solicitante' : para === 'recusada' ? 'Justificativa da recusa' : 'Comentário (opcional)',
  };
}

export interface DadosTransicao {
  comentario: string;
  previsao: string;
  prioridade: Prioridade | '';
  comoTestar: string;
  duplicadaDe: string;
}

/** Valida no cliente as exigências da transição (o servidor valida de novo). */
export function validarTransicao(m: Pick<Melhoria, 'estado' | 'previsao' | 'prioridade_final' | 'como_testar'>, para: EstadoMelhoria, d: DadosTransicao): string | null {
  if (!TRANSICOES[m.estado].includes(para)) return `Transição de estado não permitida: ${ROTULO_ESTADO[m.estado]} → ${ROTULO_ESTADO[para]}.`;
  const ex = exigenciasTransicao(para);
  const com = d.comentario.trim();
  if (com.length > 2000) return 'O comentário deve ter até 2000 caracteres.';
  if (para === 'aguardando_informacao' && !com) return 'Informe a pergunta ao solicitante.';
  if (para === 'recusada' && !com) return 'Informe a justificativa da recusa.';
  if (ex.previsao && !(d.previsao.trim() || m.previsao)) return 'Informe a versão ou o mês previsto.';
  if (d.previsao.trim().length > 40) return 'A previsão deve ter no máximo 40 caracteres.';
  if (ex.prioridade && !(d.prioridade || m.prioridade_final)) return 'Informe a prioridade final.';
  if (ex.comoTestar && !(d.comoTestar.trim() || m.como_testar)) return 'Informe como testar.';
  if (d.comoTestar.trim().length > 2000) return 'As instruções de teste devem ter no máximo 2000 caracteres.';
  if (ex.duplicadaDe && !d.duplicadaDe.trim()) return 'Informe a solicitação original.';
  const temDadoPessoal = [com, d.comoTestar].some(pareceDadoPessoal);
  if (temDadoPessoal) return MSG_DADO_PESSOAL;
  return null;
}

/**
 * Quem pode comentar (espelho de comentar_melhoria): admin; o solicitante; coordenador quando VÊ a
 * solicitação — as do seu CRAS e todos os itens do roteiro (planejada em diante), de qualquer CRAS (M-I5).
 * Funcionário só nas próprias.
 */
export function podeComentarMelhoria(
  m: Pick<Melhoria, 'solicitante_id' | 'cras_id' | 'estado'>,
  perfil: { id: string; papel: string; cras_id: string | null } | null | undefined,
): boolean {
  if (!perfil) return false;
  if (perfil.papel === 'admin' || m.solicitante_id === perfil.id) return true;
  return perfil.papel === 'coordenador' && ((!!m.cras_id && m.cras_id === perfil.cras_id) || ESTADOS_ROTEIRO.includes(m.estado));
}

/** Solicitante reabre uma entrega até 30 dias depois (com comentário). */
export function podeReabrir(m: Pick<Melhoria, 'solicitante_id' | 'estado' | 'entregue_em'>, uid: string | null | undefined, agora: Date = new Date()): boolean {
  if (!uid || m.solicitante_id !== uid || m.estado !== 'entregue' || !m.entregue_em) return false;
  return agora.getTime() <= new Date(m.entregue_em).getTime() + 30 * 86400000;
}

/** Autor corrige o próprio comentário até 15 minutos depois (não oculto). */
export function podeEditarComentario(e: Pick<EventoMelhoria, 'autor_id' | 'tipo' | 'oculto' | 'created_at'>, uid: string | null | undefined, agora: Date = new Date()): boolean {
  if (!uid || e.autor_id !== uid || e.tipo !== 'comentario' || e.oculto) return false;
  return agora.getTime() <= new Date(e.created_at).getTime() + 15 * 60000;
}

// ---------------------------------------------------------------------------
// Validação do formulário "Nova solicitação"
// ---------------------------------------------------------------------------

export interface RascunhoMelhoria {
  titulo: string;
  tipo: TipoMelhoria | '';
  area: AreaMelhoria | '';
  descricao: string;
  beneficio: string;
  alcance: AlcanceMelhoria | '';
  prioridade: Prioridade | '';
  justificativaUrgencia: string;
  prazo: string | null;
  motivoPrazo: string;
}

export const RASCUNHO_VAZIO: RascunhoMelhoria = {
  titulo: '',
  tipo: '',
  area: '',
  descricao: '',
  beneficio: '',
  alcance: '',
  prioridade: 'media',
  justificativaUrgencia: '',
  prazo: null,
  motivoPrazo: '',
};

export const MSG_DADO_PESSOAL = 'O texto parece conter CPF, NIS ou telefone. Remova antes de enviar: este espaço é visto por outras pessoas.';

// CPF (com ou sem máscara), NIS/PIS (11 dígitos, com ou sem máscara) e telefones com DDD.
const PADRAO_DADO_PESSOAL = /(\d{3}\.\d{3}\.\d{3}-\d{2})|(\d{3}\.\d{5}\.\d{2}-\d)|(?:^|\D)\d{11}(?!\d)|(\(?\d{2}\)?\s?9?\d{4}-\d{4})/;

/** Heurística simples (não substitui a revisão do admin): sequências que parecem CPF/NIS/telefone. */
export function pareceDadoPessoal(texto: string | null | undefined): boolean {
  return !!texto && PADRAO_DADO_PESSOAL.test(texto);
}

export type ErrosMelhoria = Partial<Record<keyof RascunhoMelhoria, string>>;

export function validarNovaMelhoria(d: RascunhoMelhoria, hoje: string): ErrosMelhoria {
  const e: ErrosMelhoria = {};
  const t = d.titulo.trim();
  if (t.length < 5 || t.length > 120) e.titulo = 'O título deve ter de 5 a 120 caracteres.';
  if (!d.tipo) e.tipo = 'Escolha o tipo.';
  if (!d.area) e.area = 'Escolha a área do sistema.';
  const desc = d.descricao.trim();
  if (desc.length < 10 || desc.length > 2000) e.descricao = 'A descrição deve ter de 10 a 2000 caracteres.';
  const ben = d.beneficio.trim();
  if (ben.length < 5 || ben.length > 1000) e.beneficio = 'O benefício esperado deve ter de 5 a 1000 caracteres.';
  if (!d.alcance) e.alcance = 'Escolha quem será beneficiado.';
  if (!d.prioridade) e.prioridade = 'Escolha a prioridade.';
  if (d.prioridade === 'urgente') {
    const j = d.justificativaUrgencia.trim();
    if (j.length < 10 || j.length > 500) e.justificativaUrgencia = 'Justifique a prioridade urgente (10 a 500 caracteres).';
  }
  if (d.prazo && d.prazo < hoje) e.prazo = 'O prazo desejado não pode estar no passado.';
  if (d.motivoPrazo.trim().length > 300) e.motivoPrazo = 'O motivo do prazo deve ter no máximo 300 caracteres.';
  for (const campo of ['titulo', 'descricao', 'beneficio', 'justificativaUrgencia', 'motivoPrazo'] as const) {
    if (!e[campo] && pareceDadoPessoal(d[campo])) e[campo] = MSG_DADO_PESSOAL;
  }
  return e;
}

// ---------------------------------------------------------------------------
// Roteiro
// ---------------------------------------------------------------------------

export interface GrupoPrevisao {
  previsao: string;
  itens: Melhoria[];
}

export interface Roteiro {
  emTestes: Melhoria[];
  emDesenvolvimento: Melhoria[];
  proximas: GrupoPrevisao[];
  emAnalise: Melhoria[];
  entregues: Melhoria[];
}

const porPrioridadeOrdem = (a: Melhoria, b: Melhoria) =>
  ORDEM_PRIORIDADE[a.prioridade_final ?? 'baixa'] - ORDEM_PRIORIDADE[b.prioridade_final ?? 'baixa'] ||
  (a.ordem ?? 0) - (b.ordem ?? 0) ||
  a.numero - b.numero;

/**
 * Roteiro: Em testes · Em desenvolvimento · Próximas (por previsão; prioridade final, ordem) ·
 * Em análise (só o que a RLS deixa o usuário ver) · Entregues nos últimos 60 dias.
 */
export function agruparRoteiro(lista: Melhoria[], agora: Date = new Date()): Roteiro {
  const limite = agora.getTime() - 60 * 86400000;
  const proximas = new Map<string, Melhoria[]>();
  const r: Roteiro = { emTestes: [], emDesenvolvimento: [], proximas: [], emAnalise: [], entregues: [] };
  for (const m of lista) {
    if (m.estado === 'em_testes') r.emTestes.push(m);
    else if (m.estado === 'em_desenvolvimento') r.emDesenvolvimento.push(m);
    else if (m.estado === 'planejada') {
      const p = m.previsao?.trim() || 'Sem previsão';
      proximas.set(p, [...(proximas.get(p) ?? []), m]);
    } else if (m.estado === 'em_analise' || m.estado === 'aguardando_informacao' || m.estado === 'recebida') r.emAnalise.push(m);
    else if (m.estado === 'entregue' && m.entregue_em && new Date(m.entregue_em).getTime() >= limite) r.entregues.push(m);
  }
  r.emTestes.sort(porPrioridadeOrdem);
  r.emDesenvolvimento.sort(porPrioridadeOrdem);
  r.emAnalise.sort((a, b) => b.created_at.localeCompare(a.created_at));
  r.entregues.sort((a, b) => (b.entregue_em ?? '').localeCompare(a.entregue_em ?? ''));
  r.proximas = [...proximas.entries()]
    .map(([previsao, itens]) => ({ previsao, itens: itens.sort(porPrioridadeOrdem) }))
    .sort((a, b) => (a.previsao === 'Sem previsão' ? 1 : b.previsao === 'Sem previsão' ? -1 : a.previsao.localeCompare(b.previsao, 'pt-BR', { numeric: true })));
  return r;
}

export interface FiltroLista {
  area: AreaMelhoria | '';
  tipo: TipoMelhoria | '';
  estado: EstadoMelhoria | '';
  texto: string;
}

export function filtrarMelhorias(lista: Melhoria[], f: FiltroLista): Melhoria[] {
  const t = f.texto.trim().toLowerCase();
  return lista.filter(
    (m) =>
      (!f.area || m.area === f.area) &&
      (!f.tipo || m.tipo === f.tipo) &&
      (!f.estado || m.estado === f.estado) &&
      (!t || m.titulo.toLowerCase().includes(t) || String(m.numero) === t.replace('#', '')),
  );
}

// ---------------------------------------------------------------------------
// Exportação (admin, no cliente)
// ---------------------------------------------------------------------------

/** CSV do roteiro/lista via gerarCSV (BOM, ';', anti-fórmula). Sem nome do solicitante nem textos longos. */
export function csvMelhorias(lista: Melhoria[]): string {
  return gerarCSV(
    [...lista]
      .sort((a, b) => a.numero - b.numero)
      .map((m) => ({
        numero: `#${m.numero}`,
        titulo: m.titulo,
        tipo: ROTULO_TIPO_MELHORIA[m.tipo],
        area: ROTULO_AREA[m.area],
        estado: ROTULO_ESTADO[m.estado],
        prioridade_sugerida: ROTULO_PRIORIDADE[m.prioridade_sugerida],
        prioridade_final: m.prioridade_final ? ROTULO_PRIORIDADE[m.prioridade_final] : '',
        previsao: m.previsao ?? '',
        alcance: ROTULO_ALCANCE[m.alcance],
        criada_em: formatarData(m.created_at),
        entregue_em: m.entregue_em ? formatarData(m.entregue_em) : '',
      })),
    [
      { chave: 'numero', titulo: 'Número' },
      { chave: 'titulo', titulo: 'Título' },
      { chave: 'tipo', titulo: 'Tipo' },
      { chave: 'area', titulo: 'Área' },
      { chave: 'estado', titulo: 'Estado' },
      { chave: 'prioridade_sugerida', titulo: 'Prioridade sugerida' },
      { chave: 'prioridade_final', titulo: 'Prioridade final' },
      { chave: 'previsao', titulo: 'Previsão' },
      { chave: 'alcance', titulo: 'Alcance' },
      { chave: 'criada_em', titulo: 'Criada em' },
      { chave: 'entregue_em', titulo: 'Entregue em' },
    ],
  );
}

/** Uma linha de texto segura para o arquivo Markdown: sem quebras e com caracteres de marcação escapados. */
export function linhaTextoPuro(t: string): string {
  return t.replace(/[\r\n]+/g, ' ').replace(/([\\`*_{}[\]()#+\-!|<>])/g, '\\$1').trim();
}

/**
 * Roteiro em Markdown para DOWNLOAD (arquivo .md). Nunca é renderizado no app; títulos são escapados
 * para não virarem links/HTML se alguém abrir em um visualizador.
 */
export function markdownRoteiro(r: Roteiro, geradoEm: string): string {
  const item = (m: Melhoria) =>
    `- #${m.numero} ${linhaTextoPuro(m.titulo)} (${ROTULO_AREA[m.area]}${m.prioridade_final ? `, prioridade ${ROTULO_PRIORIDADE[m.prioridade_final].toLowerCase()}` : ''})`;
  const secao = (titulo: string, itens: Melhoria[]) => [`## ${titulo}`, '', ...(itens.length ? itens.map(item) : ['- (nenhuma)']), ''];
  return [
    '# Roteiro de melhorias — CadÚnico Carnaubal',
    '',
    `Gerado em ${geradoEm}.`,
    '',
    ...secao('Em testes', r.emTestes),
    ...secao('Em desenvolvimento', r.emDesenvolvimento),
    '## Próximas',
    '',
    ...(r.proximas.length
      ? r.proximas.flatMap((g) => [`### ${linhaTextoPuro(g.previsao)}`, '', ...g.itens.map(item), ''])
      : ['- (nenhuma)', '']),
    ...secao('Entregues nos últimos 60 dias', r.entregues),
  ].join('\n');
}

export function baixarTexto(nome: string, conteudo: string, tipo = 'text/markdown;charset=utf-8'): void {
  const blob = new Blob([conteudo], { type: tipo });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------------------------------------------------------------------------
// Dados (Supabase)
// ---------------------------------------------------------------------------

export const SELECT_MELHORIA =
  'id, numero, solicitante_id, solicitante_nome, cras_id, titulo, tipo, area, descricao, beneficio, alcance, prioridade_sugerida, ' +
  'justificativa_urgencia, prazo_desejado, motivo_prazo, estado, prioridade_final, previsao, como_testar, versao_id, duplicada_de, ordem, ' +
  'entregue_em, created_at, updated_at';

export const SELECT_EVENTO =
  'id, melhoria_id, autor_id, autor_nome, tipo, estado_de, estado_para, texto, editado_em, oculto, oculto_motivo, oculto_em, created_at';

export interface FiltroBusca {
  solicitante?: string;
  cras?: string;
  estados?: EstadoMelhoria[];
}

/** Lista as melhorias visíveis (RLS) com filtro opcional; até 1000 mais recentes. */
export async function listarMelhorias(f: FiltroBusca = {}): Promise<Melhoria[]> {
  let q = supabase.from('melhorias').select(SELECT_MELHORIA);
  if (f.solicitante) q = q.eq('solicitante_id', f.solicitante);
  if (f.cras) q = q.eq('cras_id', f.cras);
  if (f.estados?.length) q = q.in('estado', f.estados);
  const { data, error } = await q.order('created_at', { ascending: false }).limit(1000);
  if (error) throw error;
  return (data ?? []) as unknown as Melhoria[];
}

export async function buscarMelhoriaPorNumero(numero: number): Promise<Melhoria | null> {
  const { data, error } = await supabase.from('melhorias').select(SELECT_MELHORIA).eq('numero', numero).maybeSingle();
  if (error) throw error;
  return (data as unknown as Melhoria) ?? null;
}

export async function buscarMelhoriaPorId(id: string): Promise<Pick<Melhoria, 'id' | 'numero' | 'titulo'> | null> {
  const { data, error } = await supabase.from('melhorias').select('id, numero, titulo').eq('id', id).maybeSingle();
  if (error) throw error;
  return (data as Pick<Melhoria, 'id' | 'numero' | 'titulo'>) ?? null;
}

export async function listarEventos(melhoriaId: string): Promise<EventoMelhoria[]> {
  const { data, error } = await supabase
    .from('melhoria_eventos')
    .select(SELECT_EVENTO)
    .eq('melhoria_id', melhoriaId)
    .order('created_at', { ascending: true })
    .order('id', { ascending: true });
  if (error) throw error;
  return (data ?? []) as unknown as EventoMelhoria[];
}

export async function criarMelhoria(d: RascunhoMelhoria): Promise<{ id: string; numero: number }> {
  const urgente = d.prioridade === 'urgente';
  const { data, error } = await supabase.rpc('criar_melhoria', {
    p_titulo: d.titulo.trim(),
    p_tipo: d.tipo,
    p_area: d.area,
    p_descricao: d.descricao.trim(),
    p_beneficio: d.beneficio.trim(),
    p_alcance: d.alcance,
    p_prioridade: d.prioridade,
    p_justificativa_urgencia: urgente ? d.justificativaUrgencia.trim() : null,
    p_prazo: d.prazo || null,
    p_motivo_prazo: d.prazo && d.motivoPrazo.trim() ? d.motivoPrazo.trim() : null,
  });
  if (error) throw error;
  const linha = (Array.isArray(data) ? data[0] : data) as { id: string; numero: number | string } | undefined;
  if (!linha) throw new Error('Resposta vazia do servidor.');
  invalidarContador();
  return { id: linha.id, numero: Number(linha.numero) };
}

export async function comentarMelhoria(id: string, texto: string): Promise<void> {
  const { error } = await supabase.rpc('comentar_melhoria', { p_id: id, p_texto: texto.trim() });
  if (error) throw error;
}

export async function editarComentario(evento: number, texto: string): Promise<void> {
  const { error } = await supabase.rpc('editar_comentario_melhoria', { p_evento: evento, p_texto: texto.trim() });
  if (error) throw error;
}

export async function ocultarComentario(evento: number, motivo: string): Promise<void> {
  const { error } = await supabase.rpc('ocultar_comentario_melhoria', { p_evento: evento, p_motivo: motivo.trim() });
  if (error) throw error;
}

export interface DadosRedacao {
  titulo: string;
  descricao: string;
  beneficio: string;
  /** null = mantém; '' = apaga; texto = substitui. */
  justificativaUrgencia: string | null;
  /** null = mantém; '' = apaga; texto = substitui. */
  motivoPrazo: string | null;
  motivo: string;
}

/** Admin remove dado pessoal escrito por engano (o texto antigo não é guardado). */
export async function redigirMelhoria(id: string, d: DadosRedacao): Promise<void> {
  const { error } = await supabase.rpc('redigir_melhoria', {
    p_id: id,
    p_titulo: d.titulo.trim(),
    p_descricao: d.descricao.trim(),
    p_beneficio: d.beneficio.trim(),
    p_motivo: d.motivo.trim(),
    p_justificativa_urgencia: d.justificativaUrgencia === null ? null : d.justificativaUrgencia.trim(),
    p_motivo_prazo: d.motivoPrazo === null ? null : d.motivoPrazo.trim(),
  });
  if (error) throw error;
}

export async function mudarEstado(id: string, para: EstadoMelhoria, d: Partial<DadosTransicao>): Promise<void> {
  const v = (t?: string) => (t && t.trim() ? t.trim() : null);
  const { error } = await supabase.rpc('mudar_estado_melhoria', {
    p_id: id,
    p_estado: para,
    p_comentario: v(d.comentario),
    p_previsao: v(d.previsao),
    p_prioridade_final: d.prioridade || null,
    p_duplicada_de: v(d.duplicadaDe),
    p_como_testar: v(d.comoTestar),
  });
  if (error) throw error;
  invalidarContador();
}

export async function triarMelhoria(id: string, prioridade: Prioridade | null, previsao: string | null, ordem: number | null): Promise<void> {
  const { error } = await supabase.rpc('triar_melhoria', {
    p_id: id,
    p_prioridade_final: prioridade,
    p_previsao: previsao,
    p_ordem: ordem,
  });
  if (error) throw error;
}

export async function marcarMelhoriaLida(id: string): Promise<void> {
  const { error } = await supabase.rpc('marcar_melhoria_lida', { p_id: id });
  if (error) throw error;
  invalidarContador();
}

export { CACHE_CONTADOR_MS, EVENTO_CONTADOR_MELHORIAS, _zerarCacheContador, invalidarContador, obterContador } from './contadorMelhorias';

const TECNICO = /row-level security|duplicate key|violates|permission denied|syntax|function .* does not exist|schema cache/i;

/** Mensagens das RPCs (já em português) são repassadas; erros técnicos viram texto amigável. */
export function mensagemErroMelhoria(e: unknown): string {
  const err = (e ?? {}) as { code?: string; message?: string };
  const msg = (err.message ?? '').trim();
  if ((err.code === '42501' || err.code === 'P0001' || err.code === '23505') && msg && !TECNICO.test(msg)) return msg;
  if (/Could not find the function|schema cache|does not exist/i.test(msg))
    return 'O banco de dados ainda não foi atualizado para a versão 5. Avise o administrador.';
  return mensagemErro(e);
}
