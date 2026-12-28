import { useMemo } from 'react';
import { CartaoGrafico } from '../graficos/base';
import GraficoLinha from '../graficos/GraficoLinha';
import GraficoBarrasH from '../graficos/GraficoBarrasH';
import MapaCalor, { faixaCalor } from '../graficos/MapaCalor';
import { CartaoIndicador, ListaPercentual, SeloStatus } from '../graficos/StatusMeta';
import Avatar from '../Avatar';
import TabelaDesempenho from './TabelaDesempenho';
import { formatarData } from '../../lib/datas';
import { formatarDuracao } from '../../lib/duracao';
import {
  NOME_DIA,
  NOME_DIA_CURTO,
  ORDEM_DIAS,
  ROTULO_INDICADOR,
  diaDaSemana,
  formatarDecimal,
  formatarPercentual,
  formatarValorIndicador,
  type DesempenhoFuncionario,
  type Indicadores,
  type ItemTipo,
  type MatrizHoraria,
  type PontoDiario,
  type ProgressoMeta,
} from '../../lib/gestao';

export interface VisaoDesempenho {
  desempenho: DesempenhoFuncionario[];
  indicadores: Indicadores;
  serie: PontoDiario[];
  tipos: ItemTipo[];
  matriz: MatrizHoraria;
  progresso: ProgressoMeta[];
  nomes: Map<string, string>;
  nomesTipos: Map<number, string>;
}

interface Props {
  visao: VisaoDesempenho;
  /** Mostra a coluna/linha de CRAS (admin vendo todos os CRAS). */
  mostrarCras?: boolean;
}

const fmtInteiro = (v: number) => formatarDecimal(v, 1);

/** Indicadores, gráficos e tabelas de desempenho (usado na página Gestão e no relatório de impressão). */
export default function PainelDesempenho({ visao, mostrarCras = false }: Props) {
  const { desempenho, indicadores: ind, serie, tipos, matriz, progresso, nomes, nomesTipos } = visao;
  const comMeta = desempenho.filter((d) => d.meta !== null);
  const pontos = useMemo(
    () =>
      serie.map((p) => ({
        rotulo: formatarData(p.dia).slice(0, 5),
        titulo: `${NOME_DIA[diaDaSemana(p.dia)]}, ${formatarData(p.dia)}`,
        valor: p.atendimentos,
        referencia: p.meta,
      })),
    [serie],
  );
  const temMetaDiaria = serie.some((p) => p.meta !== null);
  const totalSerie = serie.reduce((s, p) => s + p.atendimentos, 0);
  const melhorDia = serie.reduce<PontoDiario | null>((m, p) => (!m || p.atendimentos > m.atendimentos ? p : m), null);
  const totalTipos = tipos.reduce((s, t) => s + t.total, 0);

  return (
    <div className="painel-desempenho">
      <div className="indicadores">
        <CartaoIndicador rotulo="Total de atendimentos" valor={ind.atendimentos.toLocaleString('pt-BR')} detalhe={`${desempenho.filter((d) => d.atendimentos > 0).length} funcionário(s) com registro`} />
        <CartaoIndicador
          rotulo="Meta atingida (geral)"
          valor={formatarPercentual(ind.pct)}
          status={ind.status}
          detalhe={ind.meta === null ? 'Nenhuma meta de atendimentos no período' : `${ind.realizadoComMeta.toLocaleString('pt-BR')} de ${formatarDecimal(ind.meta)} (${ind.comMeta} com meta)`}
        />
        <CartaoIndicador rotulo="Tempo total registrado" valor={formatarDuracao(ind.segundos)} />
        <CartaoIndicador rotulo="Tempo médio por atendimento" valor={ind.tempoMedio === null ? '—' : formatarDuracao(ind.tempoMedio)} />
        <CartaoIndicador rotulo="Atendimentos por hora cronometrada" valor={formatarDecimal(ind.atendPorHora, 2)} detalhe="sobre o tempo do cronômetro" />
      </div>

      <div className="grade-graficos">
        <CartaoGrafico
          className="grafico-largo"
          titulo="Evolução diária dos atendimentos"
          subtitulo={temMetaDiaria ? 'Linha: atendimentos por dia · tracejado: meta diária (dias úteis)' : 'Atendimentos por dia (sem meta diária definida)'}
          legenda={temMetaDiaria ? [{ chave: 'linha', rotulo: 'Atendimentos' }, { chave: 'tracejado', rotulo: 'Meta diária' }] : undefined}
          vazio={serie.length === 0}
          tabela={
            <table className="tabela tabela-compacta">
              <caption className="sr-only">Atendimentos por dia</caption>
              <thead><tr><th scope="col">Data</th><th scope="col" className="num">Atendimentos</th><th scope="col" className="num">Meta diária</th></tr></thead>
              <tbody>
                {serie.map((p) => (
                  <tr key={p.dia}><th scope="row">{NOME_DIA_CURTO[diaDaSemana(p.dia)]} {formatarData(p.dia)}</th><td className="num">{p.atendimentos}</td><td className="num">{formatarDecimal(p.meta)}</td></tr>
                ))}
              </tbody>
            </table>
          }
        >
          <GraficoLinha
            pontos={pontos}
            nomeSerie="Atendimentos"
            nomeReferencia="Meta diária"
            formatar={fmtInteiro}
            descricao={`Evolução diária: ${totalSerie} atendimentos em ${serie.length} dias${melhorDia && melhorDia.atendimentos > 0 ? `; maior valor ${melhorDia.atendimentos} em ${formatarData(melhorDia.dia)}` : ''}.`}
          />
        </CartaoGrafico>

        <CartaoGrafico
          titulo="Atendimentos por funcionário"
          subtitulo="Barra: realizado · traço: meta do período"
          legenda={[{ chave: 'barra', rotulo: 'Atendimentos' }, { chave: 'marca', rotulo: 'Meta do período' }]}
          vazio={desempenho.length === 0}
          tabela={
            <table className="tabela tabela-compacta">
              <caption className="sr-only">Atendimentos e meta por funcionário</caption>
              <thead><tr><th scope="col">Funcionário</th><th scope="col" className="num">Atendimentos</th><th scope="col" className="num">Meta</th></tr></thead>
              <tbody>
                {desempenho.map((d) => (
                  <tr key={d.funcionario_id}><th scope="row">{d.nome}</th><td className="num">{d.atendimentos}</td><td className="num">{d.meta === null ? 'Sem meta' : formatarDecimal(d.meta)}</td></tr>
                ))}
              </tbody>
            </table>
          }
        >
          <GraficoBarrasH
            itens={desempenho.map((d) => ({ chave: d.funcionario_id, rotulo: d.nome, valor: d.atendimentos, meta: d.meta }))}
            nomeValor="Atendimentos"
            nomeMeta="Meta do período"
            formatar={fmtInteiro}
            descricao={`Atendimentos por funcionário, ${desempenho.length} funcionário(s). Navegue pelas barras com Tab.`}
          />
        </CartaoGrafico>

        <CartaoGrafico
          titulo="% da meta por funcionário"
          subtitulo="≥ 100% meta atingida · 80–99% atenção · < 80% abaixo · em risco: no mês corrente, o ritmo atual não alcança a meta do mês"
          vazio={comMeta.length === 0}
          textoVazio="Nenhum funcionário com meta de atendimentos no período."
          tabela={
            <table className="tabela tabela-compacta">
              <caption className="sr-only">Percentual da meta por funcionário</caption>
              <thead><tr><th scope="col">Funcionário</th><th scope="col" className="num">% da meta</th><th scope="col">Status</th></tr></thead>
              <tbody>
                {comMeta.map((d) => (
                  <tr key={d.funcionario_id}><th scope="row">{d.nome}</th><td className="num">{formatarPercentual(d.pct)}</td><td><SeloStatus status={d.status} /></td></tr>
                ))}
              </tbody>
            </table>
          }
        >
          <ListaPercentual
            descricao="Percentual da meta por funcionário"
            itens={[...comMeta]
              .sort((a, b) => (b.pct ?? 0) - (a.pct ?? 0))
              .map((d) => ({
                chave: d.funcionario_id,
                rotulo: d.nome,
                pct: d.pct,
                status: d.status,
                detalhe: `${d.atendimentos.toLocaleString('pt-BR')} de ${formatarDecimal(d.meta)}`,
                avatar: <Avatar nome={d.nome} path={d.avatar_path} tamanho="p" decorativo />,
              }))}
          />
        </CartaoGrafico>

        <CartaoGrafico
          titulo="Atendimentos por tipo"
          subtitulo="10 tipos mais frequentes; os demais somados em “Outros”. Um atendimento com 2 tipos conta nos 2."
          vazio={tipos.length === 0}
          tabela={
            <table className="tabela tabela-compacta">
              <caption className="sr-only">Atendimentos por tipo</caption>
              <thead><tr><th scope="col">Tipo</th><th scope="col" className="num">Total</th><th scope="col" className="num">%</th></tr></thead>
              <tbody>
                {tipos.map((t) => (
                  <tr key={t.chave}><th scope="row">{t.rotulo}</th><td className="num">{t.total}</td><td className="num">{formatarPercentual(totalTipos ? (t.total / totalTipos) * 100 : null)}</td></tr>
                ))}
              </tbody>
            </table>
          }
        >
          <GraficoBarrasH
            itens={tipos.map((t) => ({ chave: t.chave, rotulo: t.rotulo, valor: t.total, outros: t.outros }))}
            nomeValor="Atendimentos"
            formatar={fmtInteiro}
            descricao={`Atendimentos por tipo: ${tipos.length} itens. Navegue pelas barras com Tab.`}
          />
        </CartaoGrafico>

        <CartaoGrafico
          titulo="Quando os atendimentos acontecem"
          subtitulo="Dia da semana × hora de início (horário de Fortaleza). Intensidade da cor conforme a escala abaixo."
          vazio={matriz.maximo === 0}
          tabela={
            <table className="tabela tabela-compacta">
              <caption className="sr-only">Atendimentos por dia da semana e hora</caption>
              <thead><tr><th scope="col">Dia</th>{matriz.horas.map((h) => <th key={h} scope="col" className="num">{h}h</th>)}</tr></thead>
              <tbody>
                {ORDEM_DIAS.map((d) => (
                  <tr key={d}><th scope="row">{NOME_DIA_CURTO[d]}</th>{matriz.horas.map((h) => <td key={h} className="num">{matriz.valores[d][h]}</td>)}</tr>
                ))}
              </tbody>
            </table>
          }
        >
          <MapaCalor matriz={matriz} descricao={`Mapa de calor de atendimentos por dia da semana e hora; máximo de ${matriz.maximo} numa célula.`} />
          <p className="sr-only">
            Escala de cor em cinco faixas: {[1, 2, 3, 4, 5].map((c) => faixaCalor(c, matriz.maximo)).join('; ')} atendimentos.
          </p>
        </CartaoGrafico>
      </div>

      <h3>Desempenho por funcionário</h3>
      <TabelaDesempenho linhas={desempenho} mostrarCras={mostrarCras} />

      <h3>Metas no período</h3>
      {progresso.length === 0 ? (
        <p className="vazio">Nenhuma meta definida para os meses do período.</p>
      ) : (
        <div className="tabela-rolagem">
          <table className="tabela">
            <thead>
              <tr>
                <th scope="col">Funcionário</th>
                <th scope="col">Indicador</th>
                <th scope="col">Tipo</th>
                <th scope="col" className="num">Meta do período</th>
                <th scope="col" className="num">Realizado</th>
                <th scope="col" className="num">%</th>
                <th scope="col" className="num">Meta diária</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {[...progresso]
                .sort((a, b) => (nomes.get(a.funcionario_id) ?? '').localeCompare(nomes.get(b.funcionario_id) ?? '', 'pt-BR'))
                .map((p) => (
                  <tr key={`${p.funcionario_id}|${p.indicador}|${p.tipo_id ?? 0}`}>
                    <th scope="row">{nomes.get(p.funcionario_id) ?? 'Funcionário'}</th>
                    <td>{ROTULO_INDICADOR[p.indicador]}</td>
                    <td>{p.tipo_id === null ? 'Todos' : nomesTipos.get(Number(p.tipo_id)) ?? `Tipo ${p.tipo_id}`}</td>
                    <td className="num">{formatarValorIndicador(p.indicador, p.metaPeriodo)}</td>
                    <td className="num">{formatarValorIndicador(p.indicador, p.realizado)}</td>
                    <td className="num">{formatarPercentual(p.pct)}</td>
                    <td className="num">{formatarValorIndicador(p.indicador, p.diaria)}</td>
                    <td><SeloStatus status={p.status} /></td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="texto-suave texto-pequeno">
        Meta do período = alvo mensal × dias úteis (seg–sex) do período no mês ÷ dias úteis do mês, somando os meses.
        Feriados e ausências ainda não são descontados. No mês corrente, “Em risco” indica que a projeção pelo ritmo (realizado ÷ dias úteis decorridos × dias úteis do mês) fica abaixo da meta do mês. Metas de horas são informativas e não entram no % geral. Horas, tempo médio e atendimentos por hora usam o tempo do cronômetro (atendimentos antigos,
        sem cronômetro, contam como atendimento mas não somam tempo).
      </p>
    </div>
  );
}
