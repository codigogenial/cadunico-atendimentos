// CSVs da página Gestão (Excel pt-BR: BOM, ';', CRLF, anti injeção de fórmula — ver lib/csv.ts).
// Nenhum CSV da Gestão contém dados de famílias (NIS, nome do RF, endereço ou contato): só agregados.
import { gerarCSV } from './csv';
import { formatarData } from './datas';
import { formatarDuracao } from './duracao';
import {
  NOME_DIA,
  ORDEM_DIAS,
  ROTULO_INDICADOR,
  ROTULO_STATUS,
  alvoAjustado,
  alvoMesAjustado,
  formatarDecimal,
  inicioDoMes,
  mesCurto,
  numero,
  rotuloAlvoMeta,
  type DesempenhoFuncionario,
  type ItemTipo,
  type Meta,
  type MatrizHoraria,
  type PontoDiario,
} from './gestao';
import type { LinhaDesempenhoMeta } from './types';

const dec = (n: number | null | undefined, casas = 1) => (n === null || n === undefined ? '' : formatarDecimal(n, casas));
const pct = (n: number | null | undefined) => (n === null || n === undefined ? '' : formatarDecimal(n, 1));

export function csvDesempenho(linhas: DesempenhoFuncionario[]): string {
  return gerarCSV(
    linhas.map((d) => ({
      nome: d.nome,
      cras: d.cras_nome,
      atendimentos: d.atendimentos,
      dias_disp: dec(d.diasDisponiveis),
      ausencias: d.ausencias ?? '',
      meta: dec(d.meta),
      pct: pct(d.pct),
      status: ROTULO_STATUS[d.status],
      projecao: dec(d.projecao),
      meta_mes: dec(d.projecao === null || d.projecao === undefined ? null : d.alvoMesAtual),
      horas: formatarDuracao(d.segundos),
      meta_horas: dec(d.metaHoras),
      tempo_medio: d.tempoMedio === null ? '' : formatarDuracao(d.tempoMedio),
      por_hora: dec(d.atendPorHora, 2),
      dias: d.diasComRegistro,
    })),
    [
      { chave: 'nome', titulo: 'Funcionário' },
      { chave: 'cras', titulo: 'CRAS' },
      { chave: 'atendimentos', titulo: 'Atendimentos' },
      { chave: 'dias_disp', titulo: 'Dias disponíveis' },
      { chave: 'ausencias', titulo: 'Ausências' },
      { chave: 'meta', titulo: 'Meta ajustada do período' },
      { chave: 'pct', titulo: '% atingido' },
      { chave: 'status', titulo: 'Status' },
      { chave: 'projecao', titulo: 'Projeção do mês corrente' },
      { chave: 'meta_mes', titulo: 'Meta ajustada do mês corrente' },
      { chave: 'horas', titulo: 'Tempo cronometrado (hh:mm:ss)' },
      { chave: 'meta_horas', titulo: 'Meta de tempo cronometrado (informativa)' },
      { chave: 'tempo_medio', titulo: 'Tempo médio por atendimento (hh:mm:ss)' },
      { chave: 'por_hora', titulo: 'Atendimentos por hora cronometrada' },
      { chave: 'dias', titulo: 'Dias com registro' },
    ],
  );
}

export function csvMetas(metas: Meta[], nomes: Map<string, string>, tipos: Map<number, string>): string {
  return gerarCSV(
    metas.map((m) => ({
      mes: mesCurto(m.mes),
      funcionario: nomes.get(m.funcionario_id) ?? m.funcionario_id,
      indicador: ROTULO_INDICADOR[m.indicador],
      tipo: rotuloAlvoMeta(m, tipos),
      alvo: formatarDecimal(numero(m.alvo), 2),
      observacao: m.observacao ?? '',
    })),
    [
      { chave: 'mes', titulo: 'Mês' },
      { chave: 'funcionario', titulo: 'Funcionário' },
      { chave: 'indicador', titulo: 'Indicador' },
      { chave: 'tipo', titulo: 'Tipo / grupo de atendimento' },
      { chave: 'alvo', titulo: 'Alvo mensal' },
      { chave: 'observacao', titulo: 'Observação' },
    ],
  );
}

/** Metas no período a partir de desempenho_metas (fonte única: mesmo número da tabela, do PDF e do "Minha meta"). */
export function csvMetasPeriodo(linhas: LinhaDesempenhoMeta[], nomes: Map<string, string>, tipos: Map<number, string>, mesAtual: string): string {
  return gerarCSV(
    linhas.map((l) => {
      const corrente = inicioDoMes(l.mes) === mesAtual;
      return {
        funcionario: nomes.get(l.funcionario_id) ?? l.funcionario_nome,
        cras: l.cras_nome ?? '',
        mes: mesCurto(inicioDoMes(l.mes)),
        indicador: ROTULO_INDICADOR[l.indicador],
        tipo: rotuloAlvoMeta(l, tipos),
        alvo: dec(numero(l.alvo), 2),
        disp_periodo: dec(numero(l.dias_disponiveis_periodo)),
        disp_mes: dec(numero(l.dias_disponiveis_mes)),
        ausencias: l.ausencias_resumo ?? '',
        ajustada: dec(alvoAjustado(l)),
        realizado: dec(numero(l.realizado), 2),
        pct: l.percentual === null ? '' : pct(numero(l.percentual)),
        projecao: corrente && l.projecao !== null ? dec(numero(l.projecao)) : '',
        meta_mes: corrente ? dec(alvoMesAjustado(l)) : '',
        status: l.indicador === 'horas' ? 'Informativa' : ROTULO_STATUS[l.status],
      };
    }),
    [
      { chave: 'funcionario', titulo: 'Funcionário' },
      { chave: 'cras', titulo: 'CRAS' },
      { chave: 'mes', titulo: 'Mês' },
      { chave: 'indicador', titulo: 'Indicador' },
      { chave: 'tipo', titulo: 'Tipo / grupo de atendimento' },
      { chave: 'alvo', titulo: 'Alvo mensal' },
      { chave: 'disp_periodo', titulo: 'Dias disponíveis no período' },
      { chave: 'disp_mes', titulo: 'Dias disponíveis no mês' },
      { chave: 'ausencias', titulo: 'Ausências' },
      { chave: 'ajustada', titulo: 'Meta ajustada' },
      { chave: 'realizado', titulo: 'Realizado' },
      { chave: 'pct', titulo: '% atingido' },
      { chave: 'projecao', titulo: 'Projeção do mês corrente' },
      { chave: 'meta_mes', titulo: 'Meta ajustada do mês corrente' },
      { chave: 'status', titulo: 'Status' },
    ],
  );
}

export function csvDiario(pontos: (PontoDiario & { feriado?: string | null; ausentes?: number })[]): string {
  return gerarCSV(
    pontos.map((p) => ({
      data: formatarData(p.dia),
      dia: NOME_DIA[new Date(`${p.dia}T12:00:00Z`).getUTCDay()],
      atendimentos: p.atendimentos,
      tempo: formatarDuracao(p.segundos),
      meta: dec(p.meta),
      feriado: p.feriado ?? '',
      ausentes: p.ausentes ?? 0,
    })),
    [
      { chave: 'data', titulo: 'Data' },
      { chave: 'dia', titulo: 'Dia da semana' },
      { chave: 'atendimentos', titulo: 'Atendimentos' },
      { chave: 'tempo', titulo: 'Tempo registrado (hh:mm:ss)' },
      { chave: 'meta', titulo: 'Meta diária ajustada' },
      { chave: 'feriado', titulo: 'Feriado' },
      { chave: 'ausentes', titulo: 'Servidores ausentes' },
    ],
  );
}

export function csvPorTipo(itens: ItemTipo[]): string {
  return gerarCSV(
    itens.map((i) => ({ tipo: i.rotulo, total: i.total })),
    [
      { chave: 'tipo', titulo: 'Tipo de atendimento' },
      { chave: 'total', titulo: 'Total' },
    ],
  );
}

export function csvHorario(m: MatrizHoraria): string {
  const linhas = ORDEM_DIAS.map((d) => {
    const linha: Record<string, unknown> = { dia: NOME_DIA[d] };
    for (const h of m.horas) linha[`h${h}`] = m.valores[d][h];
    return linha;
  });
  return gerarCSV(linhas, [{ chave: 'dia', titulo: 'Dia da semana' }, ...m.horas.map((h) => ({ chave: `h${h}`, titulo: `${h}h` }))]);
}
