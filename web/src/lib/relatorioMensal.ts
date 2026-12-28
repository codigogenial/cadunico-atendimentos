// Relatório Mensal para a Secretaria (ARQUITETURA.md 11.4, G-E4).
// Todos os números vêm agregados do servidor (resumo_mensal / resumo_mensal_equipe); aqui só se organiza,
// compara e exporta. Nenhum dado pessoal de família passa por este módulo.
import { gerarCSV } from './csv';
import { formatarDuracao } from './duracao';
import { ROTULO_CATEGORIA_CURTO, formatarDecimal, nomeMes, numero } from './gestao';
import type { CategoriaAusencia, LinhaResumoEquipe, LinhaResumoMensal } from './types';

export interface ParametrosRelatorio {
  /** Primeiro dia do mês de referência (AAAA-MM-01). */
  mes: string;
  /** CRAS escolhido; null = todos (relatório municipal). */
  cras: string | null;
  /** Incluir o anexo de desempenho por servidor (desempenho_metas). */
  anexo: boolean;
}

/** Soma/subtrai meses de um AAAA-MM-01. */
export function somarMeses(mes: string, n: number): string {
  const [a, m] = mes.split('-').map(Number);
  const total = a * 12 + (m - 1) + n;
  const ano = Math.floor(total / 12);
  const mm = (total % 12) + 1;
  return `${String(ano).padStart(4, '0')}-${String(mm).padStart(2, '0')}-01`;
}

/**
 * Lê ?mes=AAAA-MM&cras=<uuid|todos>&anexo=0|1. Mês ausente/inválido/futuro ⇒ mês anterior ao de hoje
 * (fechamento). `crasForcado` (coordenador) sempre vence o parâmetro da URL.
 */
export function lerParametrosRelatorio(busca: URLSearchParams, hoje: string, crasForcado: string | null): ParametrosRelatorio {
  const atual = `${hoje.slice(0, 7)}-01`;
  const bruto = busca.get('mes') ?? '';
  let mes = /^\d{4}-(0[1-9]|1[0-2])$/.test(bruto) ? `${bruto}-01` : somarMeses(atual, -1);
  if (mes > atual) mes = atual;
  const c = busca.get('cras');
  const cras = crasForcado ?? (c && c !== 'todos' && /^[0-9a-f-]{36}$/i.test(c) ? c : null);
  return { mes, cras, anexo: busca.get('anexo') === '1' };
}

/** Variação percentual; null quando não há base (anterior ausente ou zero). */
export function variacao(atual: number | null, base: number | null): number | null {
  if (atual === null || base === null || !(base > 0)) return null;
  return ((atual - base) / base) * 100;
}

/** "+12,5%", "−3%", "0%" ou "—" (sem base). */
export function formatarVariacao(v: number | null): string {
  if (v === null || !Number.isFinite(v)) return '—';
  const r = Math.round(v * 10) / 10;
  if (r === 0) return '0%';
  return `${r > 0 ? '+' : '−'}${formatarDecimal(Math.abs(r))}%`;
}

export interface Numeros {
  atendimentos: number;
  familias: number;
  semIdentificacao: number;
  segundos: number;
  comTempo: number;
}

export interface Comparacao {
  atual: Numeros | null;
  anterior: Numeros | null;
  anoAnterior: Numeros | null;
}

export interface LinhaTipo extends Comparacao {
  tipoId: number;
  descricao: string;
}

export interface LinhaGrupo extends Comparacao {
  grupo: string;
  tipos: LinhaTipo[];
}

export interface LinhaMarcador extends Comparacao {
  marcador: string;
}

export interface LinhaCras {
  crasId: string | null;
  crasNome: string;
  numeros: Numeros | null;
  servidores: number;
  diasDisponiveis: number;
  porServidorDia: number | null;
}

export interface ResumoEquipe {
  servidores: number;
  diasDisponiveis: number;
  diasAusencia: number;
  ausenciasPorCategoria: Partial<Record<CategoriaAusencia, number>>;
  metaAjustada: number;
  realizadoMeta: number;
  /** realizado ÷ meta ajustada × 100; null sem meta. */
  pctMeta: number | null;
  porServidorDia: number | null;
  correcoesAprovadas: number;
  correcoesPendentes: number;
}

export interface RelatorioMensal {
  mes: string;
  mesAnterior: string;
  mesAnoAnterior: string;
  total: Comparacao;
  grupos: LinhaGrupo[];
  marcadores: LinhaMarcador[];
  cras: LinhaCras[];
  equipe: ResumoEquipe;
  temDados: boolean;
}

export const SEM_GRUPO = 'Sem grupo';

function paraNumeros(l: LinhaResumoMensal): Numeros {
  return {
    atendimentos: numero(l.atendimentos),
    familias: numero(l.familias),
    semIdentificacao: numero(l.sem_identificacao),
    segundos: numero(l.segundos),
    comTempo: numero(l.com_tempo),
  };
}

/** Tempo médio por atendimento cronometrado (segundos) ou null. */
export function tempoMedioSeg(n: Numeros | null): number | null {
  return n && n.comTempo > 0 ? n.segundos / n.comTempo : null;
}

const ordemPorAtual = <T extends Comparacao>(rotulo: (x: T) => string) => (a: T, b: T) =>
  (b.atual?.atendimentos ?? 0) - (a.atual?.atendimentos ?? 0) || rotulo(a).localeCompare(rotulo(b), 'pt-BR');

/** Organiza as linhas de resumo_mensal (3 meses) e resumo_mensal_equipe (mês de referência). */
export function montarRelatorioMensal(linhas: LinhaResumoMensal[], equipe: LinhaResumoEquipe[], mes: string): RelatorioMensal {
  const mesAnterior = somarMeses(mes, -1);
  const mesAnoAnterior = somarMeses(mes, -12);
  const qual = (l: LinhaResumoMensal): keyof Comparacao | null => {
    const m = `${String(l.mes).slice(0, 7)}-01`;
    if (m === mes) return 'atual';
    if (m === mesAnterior) return 'anterior';
    if (m === mesAnoAnterior) return 'anoAnterior';
    return null;
  };
  const vazio = (): Comparacao => ({ atual: null, anterior: null, anoAnterior: null });

  const total = vazio();
  const grupos = new Map<string, LinhaGrupo>();
  const tipos = new Map<string, LinhaTipo & { grupo: string }>();
  const marcadores = new Map<string, LinhaMarcador>();
  const crasNum = new Map<string, { nome: string; n: Numeros }>();

  for (const l of linhas) {
    const k = qual(l);
    if (!k) continue;
    const n = paraNumeros(l);
    const g = l.grupo?.trim() || SEM_GRUPO;
    if (l.nivel === 'total') total[k] = n;
    else if (l.nivel === 'grupo') {
      const item = grupos.get(g) ?? { grupo: g, tipos: [], ...vazio() };
      item[k] = n;
      grupos.set(g, item);
    } else if (l.nivel === 'tipo' && l.tipo_id !== null) {
      const chave = `${g}|${l.tipo_id}`;
      const item = tipos.get(chave) ?? { grupo: g, tipoId: Number(l.tipo_id), descricao: l.descricao ?? `Tipo ${l.tipo_id}`, ...vazio() };
      item[k] = n;
      tipos.set(chave, item);
    } else if (l.nivel === 'marcador' && l.marcador) {
      const item = marcadores.get(l.marcador) ?? { marcador: l.marcador, ...vazio() };
      item[k] = n;
      marcadores.set(l.marcador, item);
    } else if (l.nivel === 'cras' && k === 'atual') {
      crasNum.set(l.cras_id ?? '', { nome: l.cras_nome ?? 'Sem CRAS', n });
    }
  }

  for (const t of tipos.values()) {
    const g = grupos.get(t.grupo) ?? { grupo: t.grupo, tipos: [], ...vazio() };
    const { grupo: _g, ...linha } = t;
    void _g;
    g.tipos.push(linha);
    grupos.set(t.grupo, g);
  }
  const listaGrupos = [...grupos.values()].sort((a, b) =>
    a.grupo === SEM_GRUPO ? 1 : b.grupo === SEM_GRUPO ? -1 : ordemPorAtual<LinhaGrupo>((x) => x.grupo)(a, b),
  );
  for (const g of listaGrupos) g.tipos.sort(ordemPorAtual<LinhaTipo>((x) => x.descricao));

  // Por CRAS: junta atendimentos/famílias (resumo_mensal) com servidores e dias (resumo_mensal_equipe).
  const crasIds = new Set<string>([...crasNum.keys(), ...equipe.map((e) => e.cras_id)]);
  const listaCras: LinhaCras[] = [...crasIds].map((id) => {
    const e = equipe.find((x) => x.cras_id === id);
    const r = crasNum.get(id);
    return {
      crasId: id || null,
      crasNome: e?.cras_nome ?? r?.nome ?? 'Sem CRAS',
      numeros: r?.n ?? null,
      servidores: numero(e?.servidores),
      diasDisponiveis: numero(e?.dias_disponiveis),
      porServidorDia: e && e.atendimentos_por_servidor_dia !== null ? numero(e.atendimentos_por_servidor_dia) : null,
    };
  });
  listaCras.sort((a, b) => a.crasNome.localeCompare(b.crasNome, 'pt-BR'));

  const somar = (f: (e: LinhaResumoEquipe) => number | string | null | undefined) => equipe.reduce((s, e) => s + numero(f(e)), 0);
  const porCategoria: Partial<Record<CategoriaAusencia, number>> = {};
  for (const e of equipe) {
    for (const [cat, v] of Object.entries(e.ausencias_por_categoria ?? {})) {
      const c = cat as CategoriaAusencia;
      porCategoria[c] = (porCategoria[c] ?? 0) + numero(v);
    }
  }
  const diasDisponiveis = somar((e) => e.dias_disponiveis);
  const metaAjustada = somar((e) => e.meta_ajustada);
  const realizadoMeta = somar((e) => e.realizado_meta);
  const atendCras = listaCras.filter((c) => c.diasDisponiveis > 0).reduce((s, c) => s + (c.numeros?.atendimentos ?? 0), 0);
  const equipeResumo: ResumoEquipe = {
    servidores: somar((e) => e.servidores),
    diasDisponiveis,
    diasAusencia: somar((e) => e.dias_ausencia),
    ausenciasPorCategoria: porCategoria,
    metaAjustada,
    realizadoMeta,
    pctMeta: metaAjustada > 0 ? (realizadoMeta / metaAjustada) * 100 : null,
    porServidorDia: diasDisponiveis > 0 ? Math.round((atendCras / diasDisponiveis) * 100) / 100 : null,
    correcoesAprovadas: somar((e) => e.correcoes_aprovadas),
    correcoesPendentes: somar((e) => e.correcoes_pendentes),
  };

  return {
    mes,
    mesAnterior,
    mesAnoAnterior,
    total,
    grupos: listaGrupos,
    marcadores: [...marcadores.values()].sort((a, b) => a.marcador.localeCompare(b.marcador, 'pt-BR')),
    cras: listaCras,
    equipe: equipeResumo,
    temDados: (total.atual?.atendimentos ?? 0) > 0 || equipeResumo.servidores > 0,
  };
}

/** "5 dias de Férias, 2 de Saúde" — texto do quadro-resumo; null se não houve ausência. */
export function textoAusencias(porCategoria: Partial<Record<CategoriaAusencia, number>>): string | null {
  const itens = (Object.entries(porCategoria) as [CategoriaAusencia, number][]).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  if (itens.length === 0) return null;
  return itens.map(([c, n]) => `${formatarDecimal(n)} ${n === 1 ? 'dia' : 'dias'} (${ROTULO_CATEGORIA_CURTO[c] ?? c})`).join(', ');
}

/** Nome do arquivo: relatorio_mensal_AAAA-MM_<CRAS|Todos>.csv (sem acentos nem espaços). */
export function nomeArquivoRelatorio(mes: string, nomeCras: string | null): string {
  const slug = nomeCras
    ? nomeCras.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'CRAS'
    : 'Todos';
  return `relatorio_mensal_${mes.slice(0, 7)}_${slug}.csv`;
}

/** No CSV o "+" inicial seria neutralizado com apóstrofo (anti-fórmula): positivo vai sem sinal; negativo usa "−" (U+2212). */
const varCSV = (v: number | null) => formatarVariacao(v).replace(/^\+/, '');
const n0 = (v: number | null | undefined) => (v === null || v === undefined ? '' : v);
const d2 = (v: number | null | undefined) => (v === null || v === undefined ? '' : formatarDecimal(v, 2).replace(/\./g, ''));

/**
 * CSV com os mesmos números do relatório (gerarCSV: BOM, ';', anti-fórmula).
 * Colunas: Seção; Item; Medida; mês; mês anterior; variação; ano anterior; variação.
 */
export function csvRelatorioMensal(r: RelatorioMensal, rotuloCras: string): string {
  const linhas: Record<string, unknown>[] = [];
  const comparar = (secao: string, item: string, c: Comparacao) => {
    for (const [medida, campo] of [
      ['Atendimentos', 'atendimentos'],
      ['Famílias distintas', 'familias'],
    ] as const) {
      const a = c.atual?.[campo] ?? 0;
      const p = c.anterior ? c.anterior[campo] : null;
      const y = c.anoAnterior ? c.anoAnterior[campo] : null;
      linhas.push({
        secao,
        item,
        medida,
        atual: a,
        anterior: n0(p),
        varAnterior: varCSV(variacao(a, p)),
        anoAnterior: n0(y),
        varAno: varCSV(variacao(a, y)),
      });
    }
  };
  linhas.push({ secao: 'Cabeçalho', item: 'CRAS', medida: rotuloCras, atual: '' });
  linhas.push({ secao: 'Cabeçalho', item: 'Mês de referência', medida: nomeMes(r.mes), atual: '' });
  comparar('Resumo', 'Total', r.total);
  const tm = tempoMedioSeg(r.total.atual);
  linhas.push({ secao: 'Resumo', item: 'Total', medida: 'Atendimentos sem identificação da família', atual: r.total.atual?.semIdentificacao ?? 0 });
  linhas.push({ secao: 'Resumo', item: 'Total', medida: 'Tempo médio por atendimento cronometrado', atual: tm === null ? '' : formatarDuracao(tm) });
  linhas.push({ secao: 'Resumo', item: 'Equipe', medida: 'Servidores', atual: r.equipe.servidores });
  linhas.push({ secao: 'Resumo', item: 'Equipe', medida: 'Dias disponíveis', atual: d2(r.equipe.diasDisponiveis) });
  linhas.push({ secao: 'Resumo', item: 'Equipe', medida: 'Dias de ausência', atual: d2(r.equipe.diasAusencia) });
  for (const g of r.grupos) {
    comparar('Por grupo', g.grupo, g);
    for (const t of g.tipos) comparar(`Por tipo (${g.grupo})`, t.descricao, t);
  }
  for (const m of r.marcadores) comparar('Destaques (marcador)', m.marcador, m);
  for (const c of r.cras) {
    linhas.push({ secao: 'Por CRAS', item: c.crasNome, medida: 'Atendimentos', atual: c.numeros?.atendimentos ?? 0 });
    linhas.push({ secao: 'Por CRAS', item: c.crasNome, medida: 'Famílias distintas', atual: c.numeros?.familias ?? 0 });
    linhas.push({ secao: 'Por CRAS', item: c.crasNome, medida: 'Servidores', atual: c.servidores });
    linhas.push({ secao: 'Por CRAS', item: c.crasNome, medida: 'Atendimentos por servidor-dia disponível', atual: d2(c.porServidorDia) });
  }
  linhas.push({ secao: 'Metas', item: 'Equipe', medida: 'Soma das metas ajustadas', atual: d2(r.equipe.metaAjustada) });
  linhas.push({ secao: 'Metas', item: 'Equipe', medida: 'Realizado', atual: d2(r.equipe.realizadoMeta) });
  linhas.push({ secao: 'Qualidade', item: 'Correções', medida: 'Aprovadas no mês', atual: r.equipe.correcoesAprovadas });
  linhas.push({ secao: 'Qualidade', item: 'Correções', medida: 'Pendentes na emissão', atual: r.equipe.correcoesPendentes });

  return gerarCSV(linhas, [
    { chave: 'secao', titulo: 'Seção' },
    { chave: 'item', titulo: 'Item' },
    { chave: 'medida', titulo: 'Medida' },
    { chave: 'atual', titulo: nomeMes(r.mes) },
    { chave: 'anterior', titulo: nomeMes(r.mesAnterior) },
    { chave: 'varAnterior', titulo: 'Variação vs. mês anterior' },
    { chave: 'anoAnterior', titulo: nomeMes(r.mesAnoAnterior) },
    { chave: 'varAno', titulo: 'Variação vs. ano anterior' },
  ]);
}
