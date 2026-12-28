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
  alvoAjustado,
  alvoMesAjustado,
  diaDaSemana,
  formatarDecimal,
  formatarPercentual,
  formatarValorIndicador,
  inicioDoMes,
  mesCurto,
  numero,
  rotuloAlvoMeta,
  type DesempenhoFuncionario,
  type Indicadores,
  type ItemTipo,
  type MatrizHoraria,
  type PontoDiarioV5,
} from '../../lib/gestao';
import type { LinhaDesempenhoMeta } from '../../lib/types';

export interface VisaoDesempenho {
  desempenho: DesempenhoFuncionario[];
  indicadores: Indicadores & { coberturaTempo: number | null };
  serie: PontoDiarioV5[];
  tipos: ItemTipo[];
  matriz: MatrizHoraria;
  /** v5: linhas de desempenho_metas (uma por meta × mês). */
  metas: LinhaDesempenhoMeta[];
  nomes: Map<string, string>;
  nomesTipos: Map<number, string>;
  /** 'AAAA-MM-01' do mês corrente. */
  mesAtual: string;
}

interface Props {
  visao: VisaoDesempenho;
  /** Mostra a coluna/linha de CRAS (admin vendo todos os CRAS). */
  mostrarCras?: boolean;
  /** Relatório de impressão: mapa de calor fica fora (secundário). */
  impressao?: boolean;
}

const fmtInteiro = (v: number) => formatarDecimal(v, 1);

/** Nota do dia para a dica e a tabela: feriado e/ou ausências. */
export function notaDoDia(p: Pick<PontoDiarioV5, 'feriado' | 'ausentes'>): string | null {
  const partes: string[] = [];
  if (p.feriado) partes.push(`Feriado: ${p.feriado}`);
  if (p.ausentes > 0) partes.push(`${p.ausentes} ${p.ausentes === 1 ? 'servidor ausente' : 'servidores ausentes'}`);
  return partes.length ? partes.join(' · ') : null;
}

/** Indicadores, gráficos e tabelas de desempenho (usado na página Gestão e no relatório de impressão). */
export default function PainelDesempenho({ visao, mostrarCras = false, impressao = false }: Props) {
  const { desempenho, indicadores: ind, serie, tipos, matriz, metas, nomes, nomesTipos, mesAtual } = visao;
  const comMeta = desempenho.filter((d) => d.meta !== null);
  const pontos = useMemo(
    () =>
      serie.map((p) => ({
        rotulo: formatarData(p.dia).slice(0, 5),
        titulo: `${NOME_DIA[diaDaSemana(p.dia)]}, ${formatarData(p.dia)}`,
        valor: p.atendimentos,
        referencia: p.meta,
        faixa: !!p.feriado,
        nota: notaDoDia(p),
      })),
    [serie],
  );
  const temMetaDiaria = serie.some((p) => p.meta !== null);
  const temFeriado = serie.some((p) => p.feriado);
  const totalSerie = serie.reduce((s, p) => s + p.atendimentos, 0);
  const melhorDia = serie.reduce<PontoDiarioV5 | null>((m, p) => (!m || p.atendimentos > m.atendimentos ? p : m), null);
  const totalTipos = tipos.reduce((s, t) => s + t.total, 0);
  const variosMeses = new Set(metas.map((m) => inicioDoMes(m.mes))).size > 1;
  const metasOrdenadas = useMemo(
    () =>
      [...metas].sort(
        (a, b) =>
          (nomes.get(a.funcionario_id) ?? a.funcionario_nome).localeCompare(nomes.get(b.funcionario_id) ?? b.funcionario_nome, 'pt-BR') ||
          a.mes.localeCompare(b.mes) ||
          a.indicador.localeCompare(b.indicador) ||
          (a.grupo ?? '').localeCompare(b.grupo ?? '') ||
          (a.tipo_id ?? 0) - (b.tipo_id ?? 0),
      ),
    [metas, nomes],
  );

  return (
    <div className="painel-desempenho">
      <div className="indicadores">
        <CartaoIndicador rotulo="Total de atendimentos" valor={ind.atendimentos.toLocaleString('pt-BR')} detalhe={`${desempenho.filter((d) => d.atendimentos > 0).length} funcionário(s) com registro`} />
        <CartaoIndicador
          rotulo="% da meta (geral)"
          valor={formatarPercentual(ind.pct)}
          status={ind.meta === null ? undefined : ind.status}
          detalhe={
            ind.meta === null
              ? 'Nenhuma meta de atendimentos (todos os tipos) no período'
              : `${ind.realizadoComMeta.toLocaleString('pt-BR')} de ${formatarDecimal(ind.meta)} (meta ajustada; ${ind.comMeta} com meta)`
          }
        />
        <CartaoIndicador rotulo="Tempo total cronometrado" valor={formatarDuracao(ind.segundos)} />
        <CartaoIndicador rotulo="Tempo médio por atendimento" valor={ind.tempoMedio === null ? '—' : formatarDuracao(ind.tempoMedio)} />
        <CartaoIndicador
          rotulo="Atendimentos por hora cronometrada"
          valor={formatarDecimal(ind.atendPorHora, 2)}
          detalhe="considera só o tempo do cronômetro; não é a jornada"
        />
        <CartaoIndicador
          rotulo="% de atendimentos com tempo registrado"
          valor={formatarPercentual(ind.coberturaTempo)}
          detalhe="registros antigos, sem cronômetro, não têm tempo"
        />
      </div>

      <div className="grade-graficos">
        <CartaoGrafico
          className="grafico-largo"
          titulo="Evolução diária dos atendimentos"
          subtitulo={
            (temMetaDiaria ? 'Linha: atendimentos por dia · tracejado: meta diária ajustada (feriados e ausências descontados)' : 'Atendimentos por dia (sem meta diária definida)') +
            (temFeriado ? ' · faixa cinza: feriado' : '')
          }
          legenda={temMetaDiaria ? [{ chave: 'linha', rotulo: 'Atendimentos' }, { chave: 'tracejado', rotulo: 'Meta diária ajustada' }] : undefined}
          vazio={serie.length === 0}
          tabela={
            <table className="tabela tabela-compacta">
              <caption className="sr-only">Atendimentos por dia</caption>
              <thead>
                <tr>
                  <th scope="col">Data</th>
                  <th scope="col" className="num">Atendimentos</th>
                  <th scope="col" className="num">Meta diária</th>
                  <th scope="col">Observação</th>
                </tr>
              </thead>
              <tbody>
                {serie.map((p) => (
                  <tr key={p.dia}>
                    <th scope="row">{NOME_DIA_CURTO[diaDaSemana(p.dia)]} {formatarData(p.dia)}</th>
                    <td className="num">{p.atendimentos}</td>
                    <td className="num">{formatarDecimal(p.meta)}</td>
                    <td>{notaDoDia(p) ?? ''}</td>
                  </tr>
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
            descricao={`Evolução diária: ${totalSerie} atendimentos em ${serie.length} dias${melhorDia && melhorDia.atendimentos > 0 ? `; maior valor ${melhorDia.atendimentos} em ${formatarData(melhorDia.dia)}` : ''}${temFeriado ? `; ${serie.filter((p) => p.feriado).length} dia(s) de feriado marcados` : ''}.`}
          />
        </CartaoGrafico>

        <CartaoGrafico
          titulo="Atendimentos por funcionário"
          subtitulo="Barra: realizado · traço: meta ajustada do período"
          legenda={[{ chave: 'barra', rotulo: 'Atendimentos' }, { chave: 'marca', rotulo: 'Meta ajustada' }]}
          vazio={desempenho.length === 0}
          tabela={
            <table className="tabela tabela-compacta">
              <caption className="sr-only">Atendimentos e meta por funcionário</caption>
              <thead><tr><th scope="col">Funcionário</th><th scope="col" className="num">Atendimentos</th><th scope="col" className="num">Meta ajustada</th></tr></thead>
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
            nomeMeta="Meta ajustada"
            formatar={fmtInteiro}
            descricao={`Atendimentos por funcionário, ${desempenho.length} funcionário(s). Navegue pelas barras com Tab.`}
          />
        </CartaoGrafico>

        <CartaoGrafico
          titulo="% da meta por funcionário"
          subtitulo="Mês corrente: no ritmo ou em risco (projeção < 90% da meta ajustada do mês) · meses fechados: ≥ 100% atingida · 80–99% atenção · < 80% abaixo"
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
      </div>

      <h3 id="tabela-desempenho">Desempenho por funcionário</h3>
      <TabelaDesempenho linhas={desempenho} mostrarCras={mostrarCras} />

      <h3>Metas no período</h3>
      {metasOrdenadas.length === 0 ? (
        <p className="vazio">Nenhuma meta definida para os meses do período.</p>
      ) : (
        <div className="tabela-rolagem">
          <table className="tabela">
            <caption className="sr-only">Metas no período, com meta ajustada por feriados e ausências</caption>
            <thead>
              <tr>
                <th scope="col">Funcionário</th>
                {variosMeses && <th scope="col">Mês</th>}
                <th scope="col">Meta</th>
                <th scope="col" className="num">Alvo mensal</th>
                <th scope="col" className="num">Dias disponíveis</th>
                <th scope="col">Ausências</th>
                <th scope="col" className="num">Meta ajustada</th>
                <th scope="col" className="num">Realizado</th>
                <th scope="col" className="num">%</th>
                <th scope="col" className="num">Projeção do mês</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {metasOrdenadas.map((l) => {
                const corrente = inicioDoMes(l.mes) === mesAtual;
                const informativa = l.indicador === 'horas';
                return (
                  <tr key={`${l.meta_id}|${l.mes}`}>
                    <th scope="row">{nomes.get(l.funcionario_id) ?? l.funcionario_nome}</th>
                    {variosMeses && <td>{mesCurto(inicioDoMes(l.mes))}</td>}
                    <td>
                      {ROTULO_INDICADOR[l.indicador]} — {rotuloAlvoMeta(l, nomesTipos)}
                    </td>
                    <td className="num">{formatarValorIndicador(l.indicador, numero(l.alvo))}</td>
                    <td className="num">
                      {formatarDecimal(numero(l.dias_disponiveis_periodo))}
                      <span className="texto-suave texto-pequeno bloco">de {formatarDecimal(numero(l.dias_disponiveis_mes))} no mês</span>
                    </td>
                    <td>{l.ausencias_resumo ?? '—'}</td>
                    <td className="num">{formatarValorIndicador(l.indicador, alvoAjustado(l))}</td>
                    <td className="num">{formatarValorIndicador(l.indicador, numero(l.realizado))}</td>
                    <td className="num">{formatarPercentual(l.percentual === null ? null : numero(l.percentual))}</td>
                    <td className="num">
                      {corrente && l.projecao !== null
                        ? `${formatarValorIndicador(l.indicador, numero(l.projecao))} de ${formatarValorIndicador(l.indicador, alvoMesAjustado(l))}`
                        : '—'}
                    </td>
                    <td>{informativa ? <span className="texto-suave texto-pequeno">Informativa</span> : <SeloStatus status={l.status} />}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="texto-suave texto-pequeno">
        Meta ajustada = alvo mensal × dias disponíveis do período ÷ dias úteis do mês (seg–sex, sem feriados). Dia disponível = dia útil
        menos feriados e ausências registradas (meio período conta 0,5). O cálculo é feito no servidor e é o mesmo do cartão “Minha meta”,
        dos CSV e do PDF. No mês corrente, “Em risco” indica que a projeção (realizado até ontem ÷ dias disponíveis até ontem × dias
        disponíveis do mês) fica abaixo de 90% da meta ajustada do mês. O “% da meta (geral)” considera só metas de atendimentos de todos
        os tipos; metas por grupo/tipo aparecem em linhas próprias e metas de tempo cronometrado são informativas. Horas e tempo médio usam
        o cronômetro (atendimentos antigos, sem cronômetro, contam como atendimento mas não somam tempo).
      </p>

      {!impressao && (
        <>
          <h3>Quando os atendimentos acontecem</h3>
          <div className="grade-graficos">
            <CartaoGrafico
              className="grafico-largo"
              titulo="Dia da semana × hora de início"
              subtitulo="Horário de Fortaleza. Intensidade da cor conforme a escala abaixo. Indicador secundário (escala e horário de atendimento)."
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
        </>
      )}
    </div>
  );
}
