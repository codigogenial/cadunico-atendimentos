// CSVs da página Gestão (Excel pt-BR: BOM, ';', CRLF, anti injeção de fórmula — ver lib/csv.ts).
import { gerarCSV } from './csv';
import { formatarData } from './datas';
import { formatarDuracao } from './duracao';
import {
  NOME_DIA,
  ORDEM_DIAS,
  ROTULO_INDICADOR,
  ROTULO_STATUS,
  formatarDecimal,
  mesCurto,
  numero,
  type DesempenhoFuncionario,
  type ItemTipo,
  type Meta,
  type MatrizHoraria,
  type PontoDiario,
  type ProgressoMeta,
} from './gestao';

const dec = (n: number | null, casas = 1) => (n === null ? '' : formatarDecimal(n, casas));
const pct = (n: number | null) => (n === null ? '' : formatarDecimal(n, 1));

export function csvDesempenho(linhas: DesempenhoFuncionario[]): string {
  return gerarCSV(
    linhas.map((d) => ({
      nome: d.nome,
      cras: d.cras_nome,
      atendimentos: d.atendimentos,
      meta: dec(d.meta),
      pct: pct(d.pct),
      status: ROTULO_STATUS[d.status],
      projecao: pct(d.projecaoPct),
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
      { chave: 'meta', titulo: 'Meta do período (proporcional)' },
      { chave: 'pct', titulo: '% atingido' },
      { chave: 'status', titulo: 'Status' },
      { chave: 'projecao', titulo: 'Projeção do mês corrente (% da meta)' },
      { chave: 'horas', titulo: 'Tempo registrado (hh:mm:ss)' },
      { chave: 'meta_horas', titulo: 'Meta de horas do período' },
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
      tipo: m.tipo_id === null ? 'Todos os tipos' : tipos.get(Number(m.tipo_id)) ?? `Tipo ${m.tipo_id}`,
      alvo: formatarDecimal(numero(m.alvo), 2),
      observacao: m.observacao ?? '',
    })),
    [
      { chave: 'mes', titulo: 'Mês' },
      { chave: 'funcionario', titulo: 'Funcionário' },
      { chave: 'indicador', titulo: 'Indicador' },
      { chave: 'tipo', titulo: 'Tipo de atendimento' },
      { chave: 'alvo', titulo: 'Alvo mensal' },
      { chave: 'observacao', titulo: 'Observação' },
    ],
  );
}

export function csvProgresso(itens: ProgressoMeta[], nomes: Map<string, string>, tipos: Map<number, string>): string {
  return gerarCSV(
    itens.map((p) => ({
      funcionario: nomes.get(p.funcionario_id) ?? p.funcionario_id,
      indicador: ROTULO_INDICADOR[p.indicador],
      tipo: p.tipo_id === null ? 'Todos os tipos' : tipos.get(Number(p.tipo_id)) ?? `Tipo ${p.tipo_id}`,
      meta: dec(p.metaPeriodo),
      realizado: dec(p.realizado),
      pct: pct(p.pct),
      status: ROTULO_STATUS[p.status],
      diaria: dec(p.diaria),
    })),
    [
      { chave: 'funcionario', titulo: 'Funcionário' },
      { chave: 'indicador', titulo: 'Indicador' },
      { chave: 'tipo', titulo: 'Tipo de atendimento' },
      { chave: 'meta', titulo: 'Meta do período (proporcional)' },
      { chave: 'realizado', titulo: 'Realizado' },
      { chave: 'pct', titulo: '% atingido' },
      { chave: 'status', titulo: 'Status' },
      { chave: 'diaria', titulo: 'Meta diária' },
    ],
  );
}

export function csvDiario(pontos: PontoDiario[]): string {
  return gerarCSV(
    pontos.map((p) => ({
      data: formatarData(p.dia),
      dia: NOME_DIA[new Date(`${p.dia}T12:00:00Z`).getUTCDay()],
      atendimentos: p.atendimentos,
      tempo: formatarDuracao(p.segundos),
      meta: dec(p.meta),
    })),
    [
      { chave: 'data', titulo: 'Data' },
      { chave: 'dia', titulo: 'Dia da semana' },
      { chave: 'atendimentos', titulo: 'Atendimentos' },
      { chave: 'tempo', titulo: 'Tempo registrado (hh:mm:ss)' },
      { chave: 'meta', titulo: 'Meta diária' },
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
