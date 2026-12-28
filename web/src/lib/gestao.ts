// Lógica pura da página "Gestão" (v4): metas mensais, dias úteis, desempenho e séries.
// Sem acesso ao banco — tudo aqui é testável isoladamente (tests/gestao.test.ts).
import type { LinhaRelatorio } from './types';

export type Indicador = 'atendimentos' | 'horas';

/** public.metas (ARQUITETURA.md 10.1). */
export interface Meta {
  id: string;
  funcionario_id: string;
  /** Sempre o dia 1 do mês: 'AAAA-MM-01'. */
  mes: string;
  indicador: Indicador;
  /** null = todos os tipos. */
  tipo_id: number | null;
  /** numeric(10,2): o PostgREST pode devolver número ou texto. */
  alvo: number | string;
  observacao: string | null;
  created_at?: string;
  updated_at?: string;
}

/** Linha de public.desempenho_diario. bigint pode chegar como string. */
export interface LinhaDiaria {
  dia: string;
  funcionario_id: string;
  funcionario_nome: string;
  cras_id: string;
  cras_nome: string;
  atendimentos: number | string;
  segundos: number | string | null;
}

/** Linha de public.desempenho_horario (0=domingo..6=sábado, hora 0..23, horário de Fortaleza). */
export interface LinhaHoraria {
  dia_semana: number;
  hora: number;
  atendimentos: number | string;
}

/** em_risco: só no mês corrente, quando a projeção pelo ritmo fica abaixo de 100% da meta do mês. */
export type StatusMeta = 'atingida' | 'em_risco' | 'atencao' | 'abaixo' | 'sem_meta';

export const ROTULO_STATUS: Record<StatusMeta, string> = {
  atingida: 'Meta atingida',
  em_risco: 'Em risco',
  atencao: 'Atenção',
  abaixo: 'Abaixo da meta',
  sem_meta: 'Sem meta',
};

export const ROTULO_INDICADOR: Record<Indicador, string> = {
  atendimentos: 'Atendimentos',
  horas: 'Horas cronometradas',
};

/** Período máximo aceito pelos RPCs de desempenho. */
export const PERIODO_MAXIMO_DIAS = 366;

// ---------------------------------------------------------------------------
// Datas (ISO 'AAAA-MM-DD', sempre em UTC para não depender do fuso do aparelho)
// ---------------------------------------------------------------------------

function paraUTC(iso: string): Date {
  const [a, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d));
}

function deUTC(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function somarDias(iso: string, dias: number): string {
  const d = paraUTC(iso);
  d.setUTCDate(d.getUTCDate() + dias);
  return deUTC(d);
}

/** Dias corridos entre duas datas, inclusive (fim < inicio → 0). */
export function diasNoPeriodo(inicio: string, fim: string): number {
  const n = Math.round((paraUTC(fim).getTime() - paraUTC(inicio).getTime()) / 86400000) + 1;
  return Math.max(0, n);
}

/** 0=domingo..6=sábado. */
export function diaDaSemana(iso: string): number {
  return paraUTC(iso).getUTCDay();
}

export function ehDiaUtil(iso: string): boolean {
  const d = diaDaSemana(iso);
  return d >= 1 && d <= 5;
}

/** Primeiro dia do mês da data: 'AAAA-MM-01'. */
export function inicioDoMes(iso: string): string {
  return `${iso.slice(0, 7)}-01`;
}

export function fimDoMes(iso: string): string {
  const d = paraUTC(inicioDoMes(iso));
  return deUTC(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)));
}

export function mesAnterior(mes: string): string {
  return inicioDoMes(somarDias(inicioDoMes(mes), -1));
}

export function proximoMes(mes: string): string {
  return somarDias(fimDoMes(mes), 1);
}

/** Dias úteis (segunda a sexta) no período, inclusive. Feriados NÃO são descontados (limitação documentada). */
export function diasUteis(inicio: string, fim: string): number {
  const total = diasNoPeriodo(inicio, fim);
  if (total === 0) return 0;
  const semanas = Math.floor(total / 7);
  let uteis = semanas * 5;
  let dia = diaDaSemana(inicio);
  for (let i = 0; i < total % 7; i++) {
    if (dia >= 1 && dia <= 5) uteis++;
    dia = (dia + 1) % 7;
  }
  return uteis;
}

export function diasUteisDoMes(mes: string): number {
  return diasUteis(inicioDoMes(mes), fimDoMes(mes));
}

/** Meses ('AAAA-MM-01') que o período toca, em ordem. */
export function mesesDoPeriodo(inicio: string, fim: string): string[] {
  if (!inicio || !fim || fim < inicio) return [];
  const meses: string[] = [];
  for (let m = inicioDoMes(inicio); m <= fim; m = proximoMes(m)) meses.push(m);
  return meses;
}

/** 'AAAA-MM-01' → 'dezembro de 2026'. */
export function nomeMes(mes: string): string {
  const nomes = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const [a, m] = mes.split('-').map(Number);
  return `${nomes[m - 1]} de ${a}`;
}

/** 'AAAA-MM-01' → 'MM/AAAA'. */
export function mesCurto(mes: string): string {
  return `${mes.slice(5, 7)}/${mes.slice(0, 4)}`;
}

// ---------------------------------------------------------------------------
// Presets de período
// ---------------------------------------------------------------------------

export type Preset = 'este_mes' | 'mes_passado' | 'ultimos_30' | 'este_ano' | 'personalizado';

export const ROTULO_PRESET: Record<Preset, string> = {
  este_mes: 'Este mês (até hoje)',
  mes_passado: 'Mês passado',
  ultimos_30: 'Últimos 30 dias',
  este_ano: 'Este ano (até hoje)',
  personalizado: 'Personalizado',
};

export function periodoDoPreset(preset: Exclude<Preset, 'personalizado'>, hoje: string): { inicio: string; fim: string } {
  switch (preset) {
    case 'este_mes':
      return { inicio: inicioDoMes(hoje), fim: hoje };
    case 'mes_passado': {
      const m = mesAnterior(hoje);
      return { inicio: m, fim: fimDoMes(m) };
    }
    case 'ultimos_30':
      return { inicio: somarDias(hoje, -29), fim: hoje };
    case 'este_ano':
      return { inicio: `${hoje.slice(0, 4)}-01-01`, fim: hoje };
  }
}

/** Identifica o preset que gera exatamente o período (senão 'personalizado'). */
export function presetDoPeriodo(inicio: string, fim: string, hoje: string): Preset {
  for (const p of ['este_mes', 'mes_passado', 'ultimos_30', 'este_ano'] as const) {
    const r = periodoDoPreset(p, hoje);
    if (r.inicio === inicio && r.fim === fim) return p;
  }
  return 'personalizado';
}

/** Mensagem de erro do período (null = válido). */
export function erroPeriodo(inicio: string, fim: string): string | null {
  if (!inicio || !fim) return 'Informe as datas inicial e final do período.';
  if (inicio > fim) return 'Período inválido: a data inicial deve ser menor ou igual à final.';
  if (diasNoPeriodo(inicio, fim) > PERIODO_MAXIMO_DIAS) return `O período máximo é de ${PERIODO_MAXIMO_DIAS} dias.`;
  return null;
}

// ---------------------------------------------------------------------------
// Metas
// ---------------------------------------------------------------------------

export function numero(v: number | string | null | undefined): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Meta do período para UMA meta mensal: alvo × (dias úteis do período dentro do mês ÷ dias úteis do mês).
 * Período fora do mês → 0.
 */
export function metaProporcional(alvo: number, mes: string, inicio: string, fim: string): number {
  const ini = inicio > inicioDoMes(mes) ? inicio : inicioDoMes(mes);
  const fimM = fimDoMes(mes);
  const f = fim < fimM ? fim : fimM;
  if (f < ini) return 0;
  const doMes = diasUteisDoMes(mes);
  return doMes ? (alvo * diasUteis(ini, f)) / doMes : 0;
}

/** Meta diária = alvo ÷ dias úteis do mês. */
export function metaDiaria(alvo: number, mes: string): number {
  const d = diasUteisDoMes(mes);
  return d ? alvo / d : 0;
}

/** Filtro de metas por funcionário/indicador/tipo (tipo null = metas gerais, de todos os tipos). */
export function metasDe(metas: Meta[], funcionarioId: string, indicador: Indicador, tipoId: number | null = null): Meta[] {
  return metas.filter((m) => m.funcionario_id === funcionarioId && m.indicador === indicador && (m.tipo_id ?? null) === tipoId);
}

/**
 * Soma das metas proporcionais do período (somando os meses que o período toca).
 * null quando nenhuma meta correspondente existe em nenhum dos meses.
 */
export function metaDoPeriodo(metas: Meta[], inicio: string, fim: string): number | null {
  const meses = new Set(mesesDoPeriodo(inicio, fim));
  const doPeriodo = metas.filter((m) => meses.has(inicioDoMes(m.mes)));
  if (doPeriodo.length === 0) return null;
  return doPeriodo.reduce((s, m) => s + metaProporcional(numero(m.alvo), inicioDoMes(m.mes), inicio, fim), 0);
}

/** % atingido (null sem meta positiva). */
export function percentual(realizado: number, meta: number | null): number | null {
  if (meta === null || !(meta > 0)) return null;
  return (realizado / meta) * 100;
}

/**
 * Projeção do mês corrente pelo ritmo: realizado ÷ dias úteis decorridos (até hoje, inclusive) × dias úteis do mês.
 * null fora do mês corrente ou antes do 1º dia útil.
 */
export function projecaoDoMes(realizadoNoMes: number, mes: string, hoje: string): number | null {
  const m = inicioDoMes(mes);
  if (inicioDoMes(hoje) !== m) return null;
  const decorridos = diasUteis(m, hoje);
  if (decorridos === 0) return null;
  return (realizadoNoMes / decorridos) * diasUteisDoMes(m);
}

/**
 * Status com o risco do mês corrente: se a projeção pelo ritmo ficar abaixo de 100% do alvo mensal,
 * "Meta atingida"/"Atenção" viram "Em risco" (mesmo que o proporcional esteja ok). "Abaixo" continua "Abaixo".
 * Meses encerrados seguem pelo realizado.
 */
export function statusComRisco(status: StatusMeta, projecao: number | null, alvoMes: number | null): StatusMeta {
  if (projecao === null || alvoMes === null || !(alvoMes > 0)) return status;
  if ((status === 'atingida' || status === 'atencao') && projecao < alvoMes) return 'em_risco';
  return status;
}

/** ≥100 atingida, 80–99 atenção, <80 abaixo; sem meta = 'sem_meta'. */
export function statusMeta(pct: number | null): StatusMeta {
  if (pct === null || !Number.isFinite(pct)) return 'sem_meta';
  if (pct >= 100) return 'atingida';
  if (pct >= 80) return 'atencao';
  return 'abaixo';
}

export function formatarPercentual(pct: number | null): string {
  if (pct === null || !Number.isFinite(pct)) return '—';
  // Abaixo de 100% arredonda para baixo: 99,9% não pode aparecer como "100%" ao lado de "Atenção".
  const v = pct < 100 ? Math.floor(pct) : Math.round(pct);
  return `${v.toLocaleString('pt-BR')}%`;
}

/** Número com até 1 casa decimal no padrão brasileiro (12 → "12"; 12,46 → "12,5"). */
export function formatarDecimal(n: number | null, casas = 1): string {
  if (n === null || !Number.isFinite(n)) return '—';
  return n.toLocaleString('pt-BR', { maximumFractionDigits: casas, minimumFractionDigits: 0 });
}

/** Valor do indicador formatado (horas com 1 casa; atendimentos inteiros ou 1 casa se fracionado). */
export function formatarValorIndicador(indicador: Indicador, v: number | null): string {
  if (v === null) return '—';
  return indicador === 'horas' ? `${formatarDecimal(v)} h` : formatarDecimal(v);
}

// ---------------------------------------------------------------------------
// Desempenho por funcionário
// ---------------------------------------------------------------------------

export interface PessoaGestao {
  id: string;
  nome: string;
  avatar_path?: string | null;
  cras_id?: string | null;
  ativo?: boolean;
  papel?: string;
}

export interface DesempenhoFuncionario {
  funcionario_id: string;
  nome: string;
  avatar_path: string | null;
  cras_nome: string;
  atendimentos: number;
  segundos: number;
  diasComRegistro: number;
  /** Meta proporcional de atendimentos (todos os tipos) no período; null = sem meta. */
  meta: number | null;
  pct: number | null;
  status: StatusMeta;
  /** % da meta do mês corrente projetado pelo ritmo (só quando o período inclui hoje e há meta no mês). */
  projecaoPct: number | null;
  /** Alvo mensal de atendimentos do mês corrente (quando há projeção). */
  alvoMesAtual: number | null;
  /** Meta proporcional de horas (todos os tipos); null = sem meta. */
  metaHoras: number | null;
  pctHoras: number | null;
  /** Segundos por atendimento (só quando há tempo registrado). */
  tempoMedio: number | null;
  /** Atendimentos por hora de tempo registrado. */
  atendPorHora: number | null;
}

export function tempoMedio(atendimentos: number, segundos: number): number | null {
  return atendimentos > 0 && segundos > 0 ? segundos / atendimentos : null;
}

export function atendimentosPorHora(atendimentos: number, segundos: number): number | null {
  return segundos > 0 ? atendimentos / (segundos / 3600) : null;
}

/**
 * Consolida o desempenho de cada funcionário no período. Inclui quem tem registro, quem tem meta
 * e as pessoas informadas (ex.: funcionários ativos do CRAS, para aparecerem mesmo com zero).
 */
export function desempenhoPorFuncionario(
  diario: LinhaDiaria[],
  metas: Meta[],
  pessoas: PessoaGestao[],
  inicio: string,
  fim: string,
  /** Hoje (ISO): ativa o status "Em risco" quando o período inclui o mês corrente até hoje. */
  hoje?: string,
): DesempenhoFuncionario[] {
  const base = new Map<string, { nome: string; cras: string; atend: number; seg: number; dias: Set<string> }>();
  const garantir = (id: string, nome: string, cras = '') => {
    let b = base.get(id);
    if (!b) {
      b = { nome, cras, atend: 0, seg: 0, dias: new Set() };
      base.set(id, b);
    }
    return b;
  };
  for (const l of diario) {
    const b = garantir(l.funcionario_id, l.funcionario_nome, l.cras_nome);
    if (!b.cras) b.cras = l.cras_nome;
    const a = numero(l.atendimentos);
    b.atend += a;
    b.seg += numero(l.segundos);
    if (a > 0) b.dias.add(l.dia);
  }
  const porId = new Map(pessoas.map((p) => [p.id, p]));
  for (const p of pessoas) garantir(p.id, p.nome);
  const meses = new Set(mesesDoPeriodo(inicio, fim));
  for (const m of metas) {
    if (meses.has(inicioDoMes(m.mes)) && !base.has(m.funcionario_id)) {
      garantir(m.funcionario_id, porId.get(m.funcionario_id)?.nome ?? 'Funcionário');
    }
  }
  const saida: DesempenhoFuncionario[] = [];
  for (const [id, b] of base) {
    const meta = metaDoPeriodo(metasDe(metas, id, 'atendimentos'), inicio, fim);
    const metaHoras = metaDoPeriodo(metasDe(metas, id, 'horas'), inicio, fim);
    const pct = percentual(b.atend, meta);
    let projecaoPct: number | null = null;
    let alvoMesAtual: number | null = null;
    let status = statusMeta(pct);
    // Só quando o período cobre o mês corrente desde o dia 1 (o diário só traz os dias do período).
    if (hoje && inicio <= inicioDoMes(hoje) && fim >= hoje) {
      const mesAtual = inicioDoMes(hoje);
      const alvoMes = metasDe(metas, id, 'atendimentos').find((m) => inicioDoMes(m.mes) === mesAtual);
      if (alvoMes) {
        let noMes = 0;
        for (const l of diario) if (l.funcionario_id === id && l.dia >= mesAtual && l.dia <= hoje) noMes += numero(l.atendimentos);
        const proj = projecaoDoMes(noMes, mesAtual, hoje);
        projecaoPct = percentual(proj ?? 0, numero(alvoMes.alvo));
        if (proj !== null) {
          status = statusComRisco(status, proj, numero(alvoMes.alvo));
          alvoMesAtual = numero(alvoMes.alvo);
        } else projecaoPct = null;
      }
    }
    saida.push({
      funcionario_id: id,
      nome: porId.get(id)?.nome ?? b.nome,
      avatar_path: porId.get(id)?.avatar_path ?? null,
      cras_nome: b.cras,
      atendimentos: b.atend,
      segundos: b.seg,
      diasComRegistro: b.dias.size,
      meta,
      pct,
      status,
      projecaoPct,
      alvoMesAtual,
      metaHoras,
      pctHoras: percentual(b.seg / 3600, metaHoras),
      tempoMedio: tempoMedio(b.atend, b.seg),
      atendPorHora: atendimentosPorHora(b.atend, b.seg),
    });
  }
  return saida.sort((x, y) => y.atendimentos - x.atendimentos || x.nome.localeCompare(y.nome, 'pt-BR'));
}

export interface Indicadores {
  atendimentos: number;
  segundos: number;
  tempoMedio: number | null;
  atendPorHora: number | null;
  /** Soma das metas (só de quem tem meta de atendimentos). */
  meta: number | null;
  /** Realizado de quem tem meta (para o % geral não ser inflado por quem não tem). */
  realizadoComMeta: number;
  pct: number | null;
  status: StatusMeta;
  comMeta: number;
}

export function indicadoresGerais(desempenho: DesempenhoFuncionario[]): Indicadores {
  let atendimentos = 0;
  let segundos = 0;
  let meta = 0;
  let realizadoComMeta = 0;
  let comMeta = 0;
  for (const d of desempenho) {
    atendimentos += d.atendimentos;
    segundos += d.segundos;
    if (d.meta !== null) {
      meta += d.meta;
      realizadoComMeta += d.atendimentos;
      comMeta++;
    }
  }
  const metaTotal = comMeta ? meta : null;
  const pct = percentual(realizadoComMeta, metaTotal);
  // Mês corrente: projeção geral = soma das projeções individuais × alvo do mês.
  let projecao = 0;
  let alvoMes = 0;
  for (const d of desempenho) {
    if (d.projecaoPct === null || d.alvoMesAtual === null) continue;
    projecao += (d.projecaoPct / 100) * d.alvoMesAtual;
    alvoMes += d.alvoMesAtual;
  }
  return {
    atendimentos,
    segundos,
    tempoMedio: tempoMedio(atendimentos, segundos),
    atendPorHora: atendimentosPorHora(atendimentos, segundos),
    meta: metaTotal,
    realizadoComMeta,
    pct,
    status: alvoMes > 0 ? statusComRisco(statusMeta(pct), projecao, alvoMes) : statusMeta(pct),
    comMeta,
  };
}

// ---------------------------------------------------------------------------
// Progresso de cada meta (inclui metas por tipo e de horas)
// ---------------------------------------------------------------------------

export interface ProgressoMeta {
  funcionario_id: string;
  indicador: Indicador;
  tipo_id: number | null;
  /** Metas mensais agrupadas (uma por mês que o período toca), em ordem de mês. */
  metas: Meta[];
  /** Soma das metas proporcionais ao período. */
  metaPeriodo: number;
  realizado: number;
  pct: number | null;
  status: StatusMeta;
  /** % do alvo do mês corrente projetado pelo ritmo (null fora do mês corrente). */
  projecaoPct: number | null;
  /** Meta diária do mês mais recente do período (alvo ÷ dias úteis do mês). */
  diaria: number;
}

/**
 * Progresso de cada meta no período, agrupando os meses (funcionário × indicador × tipo).
 * Metas gerais usam desempenho_diario; metas por tipo usam relatorio_atendimentos do mesmo período
 * (um atendimento com 2 tipos conta para os 2).
 */
export function progressoDasMetas(
  metas: Meta[],
  diario: LinhaDiaria[],
  porTipo: LinhaRelatorio[],
  inicio: string,
  fim: string,
  hoje?: string,
): ProgressoMeta[] {
  const meses = new Set(mesesDoPeriodo(inicio, fim));
  const grupos = new Map<string, Meta[]>();
  for (const m of metas) {
    if (!meses.has(inicioDoMes(m.mes))) continue;
    const k = `${m.funcionario_id}|${m.indicador}|${m.tipo_id ?? 0}`;
    grupos.set(k, [...(grupos.get(k) ?? []), m]);
  }
  const saida: ProgressoMeta[] = [];
  for (const lista of grupos.values()) {
    const ordenadas = [...lista].sort((a, b) => a.mes.localeCompare(b.mes));
    const { funcionario_id, indicador } = ordenadas[0];
    const tipo_id = ordenadas[0].tipo_id ?? null;
    let realizado = 0;
    if (tipo_id === null) {
      for (const l of diario) {
        if (l.funcionario_id !== funcionario_id || l.dia < inicio || l.dia > fim) continue;
        realizado += indicador === 'horas' ? numero(l.segundos) / 3600 : numero(l.atendimentos);
      }
    } else {
      for (const l of porTipo) {
        if (l.funcionario_id !== funcionario_id || Number(l.tipo_id) !== Number(tipo_id)) continue;
        realizado += indicador === 'horas' ? numero(l.tempo_total_segundos) / 3600 : numero(l.total);
      }
    }
    const metaPeriodo = metaDoPeriodo(ordenadas, inicio, fim) ?? 0;
    const pct = percentual(realizado, metaPeriodo);
    const ultima = ordenadas[ordenadas.length - 1];
    let status = statusMeta(pct);
    let projecaoPct: number | null = null;
    // Risco do mês corrente: só para metas gerais (o realizado por tipo não tem o dia).
    if (hoje && inicio <= inicioDoMes(hoje) && fim >= hoje && inicioDoMes(ultima.mes) === inicioDoMes(hoje) && tipo_id === null) {
      const mesAtual = inicioDoMes(hoje);
      let noMes = 0;
      for (const l of diario) {
        if (l.funcionario_id !== funcionario_id || l.dia < mesAtual || l.dia > hoje) continue;
        noMes += indicador === 'horas' ? numero(l.segundos) / 3600 : numero(l.atendimentos);
      }
      const proj = projecaoDoMes(noMes, mesAtual, hoje);
      if (proj !== null) {
        projecaoPct = percentual(proj, numero(ultima.alvo));
        status = statusComRisco(status, proj, numero(ultima.alvo));
      }
    }
    saida.push({
      funcionario_id,
      indicador,
      tipo_id,
      metas: ordenadas,
      metaPeriodo,
      realizado,
      pct,
      status,
      projecaoPct,
      diaria: metaDiaria(numero(ultima.alvo), inicioDoMes(ultima.mes)),
    });
  }
  return saida;
}

// ---------------------------------------------------------------------------
// Séries para os gráficos
// ---------------------------------------------------------------------------

export interface PontoDiario {
  dia: string;
  atendimentos: number;
  segundos: number;
  /** Meta diária somada dos funcionários com meta (null em fim de semana ou sem meta). */
  meta: number | null;
}

/** Série diária do período com zero nos dias sem registro e a meta diária de atendimentos (só dias úteis). */
export function serieDiaria(diario: LinhaDiaria[], metas: Meta[], inicio: string, fim: string, funcionarioId?: string | null): PontoDiario[] {
  const porDia = new Map<string, { a: number; s: number }>();
  for (const l of diario) {
    if (funcionarioId && l.funcionario_id !== funcionarioId) continue;
    const p = porDia.get(l.dia) ?? { a: 0, s: 0 };
    p.a += numero(l.atendimentos);
    p.s += numero(l.segundos);
    porDia.set(l.dia, p);
  }
  const gerais = metas.filter((m) => m.indicador === 'atendimentos' && (m.tipo_id ?? null) === null && (!funcionarioId || m.funcionario_id === funcionarioId));
  const diariaPorMes = new Map<string, number>();
  for (const m of gerais) {
    const mes = inicioDoMes(m.mes);
    diariaPorMes.set(mes, (diariaPorMes.get(mes) ?? 0) + metaDiaria(numero(m.alvo), mes));
  }
  const pontos: PontoDiario[] = [];
  const total = Math.min(diasNoPeriodo(inicio, fim), PERIODO_MAXIMO_DIAS + 1);
  for (let i = 0; i < total; i++) {
    const dia = somarDias(inicio, i);
    const p = porDia.get(dia);
    const diaria = diariaPorMes.get(inicioDoMes(dia));
    pontos.push({ dia, atendimentos: p?.a ?? 0, segundos: p?.s ?? 0, meta: diaria !== undefined && ehDiaUtil(dia) ? diaria : null });
  }
  return pontos;
}

export interface ItemTipo {
  chave: string;
  rotulo: string;
  total: number;
  /** true no item "Outros" (soma da cauda). */
  outros?: boolean;
}

/** Top N tipos por total; o resto vira "Outros (k tipos)". */
export function topTipos(linhas: LinhaRelatorio[], n = 10): ItemTipo[] {
  const mapa = new Map<string, ItemTipo>();
  for (const l of linhas) {
    const k = String(l.tipo_id);
    const atual = mapa.get(k) ?? { chave: k, rotulo: l.descricao, total: 0 };
    atual.total += numero(l.total);
    mapa.set(k, atual);
  }
  const ordenados = [...mapa.values()].filter((i) => i.total > 0).sort((a, b) => b.total - a.total || a.rotulo.localeCompare(b.rotulo, 'pt-BR'));
  if (ordenados.length <= n) return ordenados;
  const resto = ordenados.slice(n);
  return [
    ...ordenados.slice(0, n),
    { chave: 'outros', rotulo: `Outros (${resto.length} tipos)`, total: resto.reduce((s, i) => s + i.total, 0), outros: true },
  ];
}

/** Ordem de exibição dos dias da semana (segunda primeiro). */
export const ORDEM_DIAS = [1, 2, 3, 4, 5, 6, 0];
export const NOME_DIA_CURTO = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
export const NOME_DIA = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];

export interface MatrizHoraria {
  /** valores[dia_semana][hora] */
  valores: number[][];
  /** Horas exibidas (faixa com dados, no mínimo 7h–18h). */
  horas: number[];
  maximo: number;
}

export function matrizHoraria(linhas: LinhaHoraria[]): MatrizHoraria {
  const valores = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  let min = 7;
  let max = 18;
  let maximo = 0;
  for (const l of linhas) {
    const d = Number(l.dia_semana);
    const h = Number(l.hora);
    if (!(d >= 0 && d <= 6 && h >= 0 && h <= 23)) continue;
    const v = numero(l.atendimentos);
    valores[d][h] += v;
    if (v > 0) {
      min = Math.min(min, h);
      max = Math.max(max, h);
    }
  }
  for (const linha of valores) for (const v of linha) maximo = Math.max(maximo, v);
  const horas: number[] = [];
  for (let h = min; h <= max; h++) horas.push(h);
  return { valores, horas, maximo };
}

/** Classe 0..5 do mapa de calor (0 = sem atendimento; 1..5 = quintos do máximo). */
export function classeCalor(valor: number, maximo: number): number {
  if (!(valor > 0) || !(maximo > 0)) return 0;
  return Math.min(5, Math.max(1, Math.ceil((valor / maximo) * 5)));
}

// ---------------------------------------------------------------------------
// Utilidades de tabela
// ---------------------------------------------------------------------------

export type Direcao = 'asc' | 'desc';

/** Ordena por uma chave; null/undefined sempre por último. Textos em pt-BR. */
export function ordenarPor<T>(itens: T[], valor: (i: T) => number | string | null | undefined, direcao: Direcao): T[] {
  const fator = direcao === 'asc' ? 1 : -1;
  return [...itens].sort((a, b) => {
    const va = valor(a);
    const vb = valor(b);
    const na = va === null || va === undefined;
    const nb = vb === null || vb === undefined;
    if (na || nb) return na === nb ? 0 : na ? 1 : -1;
    if (typeof va === 'string' || typeof vb === 'string') return String(va).localeCompare(String(vb), 'pt-BR') * fator;
    return (va - vb) * fator;
  });
}

/** Valida o alvo digitado ("12", "12,5", "1.234,5"); devolve o número ou uma mensagem de erro. */
export function lerAlvo(texto: string): number | string {
  const limpo = texto.trim().replace(/\s+/g, '');
  if (!limpo) return 'Informe o alvo da meta.';
  const normal = limpo.includes(',') ? limpo.replace(/\./g, '').replace(',', '.') : limpo;
  if (!/^\d+(\.\d{1,2})?$/.test(normal)) return 'Alvo inválido: use um número com até 2 casas decimais.';
  const n = Number(normal);
  if (!(n > 0) || n > 100000) return 'O alvo deve ser maior que 0 e no máximo 100.000.';
  return n;
}

/** Chave de unicidade da meta: funcionário + mês + indicador + tipo. */
export function chaveMeta(m: Pick<Meta, 'funcionario_id' | 'mes' | 'indicador' | 'tipo_id'>): string {
  return `${m.funcionario_id}|${inicioDoMes(m.mes)}|${m.indicador}|${m.tipo_id ?? 0}`;
}
