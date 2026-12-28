import { formatarData, formatarDataHora } from './datas';
import { formatarDuracao } from './duracao';
import { vazioParaNull } from './texto';
import { formatarContato } from './perfil';
import type { AtendimentoDetalhado, AtendimentoInsert, CampoCorrigivel, SolicitacaoCorrecao, StatusCorrecao } from './types';

export const CAMPOS_CORRIGIVEIS: readonly CampoCorrigivel[] = [
  'data',
  'nis',
  'codigo_familiar',
  'nome_rf',
  'endereco',
  'referencia',
  'contato',
  'observacoes',
  'acoes_realizadas',
];

const ROTULOS: Record<string, string> = {
  data: 'Data',
  nis: 'NIS',
  codigo_familiar: 'Código familiar',
  nome_rf: 'Nome do RF',
  endereco: 'Endereço',
  referencia: 'Referência',
  contato: 'Contato',
  observacoes: 'Observações',
  acoes_realizadas: 'Ações realizadas',
  inicio_em: 'Início',
  fim_em: 'Fim',
  duracao_segundos: 'Duração',
  tipos: 'Tipos de atendimento',
};

export const ROTULO_STATUS: Record<StatusCorrecao, string> = {
  pendente: 'Pendente',
  aprovada: 'Aprovada',
  rejeitada: 'Rejeitada',
  cancelada: 'Cancelada',
};

export const ROTULO_TIPO_CORRECAO = { alteracao: 'Alterar dados', exclusao: 'Excluir registro' } as const;

export function rotuloCampo(chave: string): string {
  return ROTULOS[chave] ?? chave;
}

function normalizarValor(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  return vazioParaNull(String(v));
}

/** Só as chaves cujo valor proposto difere do original (comparação já normalizada: trim e vazio = null). */
export function camposAlterados(
  original: Partial<Record<CampoCorrigivel, unknown>>,
  proposto: AtendimentoInsert,
): Partial<Record<CampoCorrigivel, string | null>> {
  const saida: Partial<Record<CampoCorrigivel, string | null>> = {};
  for (const k of CAMPOS_CORRIGIVEIS) {
    const novo = normalizarValor(proposto[k]);
    if (novo !== normalizarValor(original[k])) saida[k] = novo;
  }
  return saida;
}

/** Tipos propostos se o conjunto mudou; null = manter os atuais. */
export function tiposAlterados(atuais: number[], propostos: number[]): number[] | null {
  const a = [...new Set(atuais)].sort((x, y) => x - y);
  const p = [...new Set(propostos)].sort((x, y) => x - y);
  if (a.length === p.length && a.every((v, i) => v === p[i])) return null;
  return p;
}

/** Texto exibido para um valor de campo do atendimento. */
export function formatarValorCampo(chave: string, valor: unknown): string {
  if (valor === null || valor === undefined || valor === '') return '—';
  if (chave === 'data') return formatarData(String(valor));
  if (chave === 'contato') return formatarContato(String(valor));
  if (chave === 'inicio_em' || chave === 'fim_em') return formatarDataHora(String(valor)) || String(valor);
  if (chave === 'duracao_segundos') return formatarDuracao(valor as number) || String(valor);
  if (typeof valor === 'object') return JSON.stringify(valor);
  return String(valor);
}

/** Última solicitação (mais recente) de cada atendimento. */
export function ultimaPorAtendimento(lista: SolicitacaoCorrecao[]): Map<string, SolicitacaoCorrecao> {
  const mapa = new Map<string, SolicitacaoCorrecao>();
  for (const s of lista) {
    if (!s.atendimento_id) continue;
    const atual = mapa.get(s.atendimento_id);
    if (!atual || s.created_at > atual.created_at) mapa.set(s.atendimento_id, s);
  }
  return mapa;
}

export interface LinhaDiferenca {
  chave: string;
  rotulo: string;
  atual: string;
  proposto: string;
}

function tiposDoSnapshot(snapshot: Record<string, unknown> | null | undefined): number[] | null {
  if (!snapshot) return null;
  for (const k of ['tipos', 'tipo_ids', 'tipos_ids']) {
    const v = snapshot[k];
    if (Array.isArray(v) && v.every((x) => typeof x === 'number' || /^\d+$/.test(String(x)))) return v.map(Number);
  }
  const at = snapshot.atendimento_tipos;
  if (Array.isArray(at)) {
    const ids = at.map((x) => Number((x as { tipo_id?: unknown })?.tipo_id)).filter((n) => Number.isFinite(n));
    if (ids.length) return ids;
  }
  return null;
}

/**
 * Tabela "atual × proposto" só com o que muda. Para pendentes usa o atendimento atual;
 * para as já revisadas prefere o snapshot (estado no momento do pedido), se o backend guardar.
 */
export function diferencas(
  s: SolicitacaoCorrecao,
  atendimento: AtendimentoDetalhado | null,
  nomeTipo: (id: number) => string,
): LinhaDiferenca[] {
  if (s.tipo === 'exclusao') return [];
  const snapshot = s.snapshot && typeof s.snapshot === 'object' ? s.snapshot : null;
  const base: Record<string, unknown> | null =
    s.status !== 'pendente' && snapshot ? snapshot : ((atendimento as unknown as Record<string, unknown>) ?? snapshot);
  const linhas: LinhaDiferenca[] = [];
  for (const [chave, valor] of Object.entries(s.dados_propostos ?? {})) {
    linhas.push({
      chave,
      rotulo: rotuloCampo(chave),
      atual: base ? formatarValorCampo(chave, base[chave]) : '(indisponível)',
      proposto: formatarValorCampo(chave, valor),
    });
  }
  if (s.tipos_propostos) {
    const atuais =
      (s.status !== 'pendente' ? tiposDoSnapshot(snapshot) : null) ??
      atendimento?.atendimento_tipos?.map((t) => t.tipo_id) ??
      tiposDoSnapshot(snapshot);
    const nomes = (ids: number[]) =>
      ids
        .map(nomeTipo)
        .sort((a, b) => a.localeCompare(b, 'pt-BR'))
        .join('; ') || '—';
    linhas.push({
      chave: 'tipos',
      rotulo: rotuloCampo('tipos'),
      atual: atuais ? nomes(atuais) : '(indisponível)',
      proposto: nomes(s.tipos_propostos.map(Number)),
    });
  }
  return linhas;
}

export function validarMotivo(motivo: string): string | null {
  const t = motivo.trim();
  if (t.length < 5) return 'Descreva o motivo (mínimo de 5 caracteres).';
  if (t.length > 1000) return 'O motivo deve ter no máximo 1000 caracteres.';
  return null;
}
