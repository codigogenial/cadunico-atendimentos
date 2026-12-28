import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import Carregando from '../components/Carregando';
import Mensagem from '../components/Mensagem';
import { SeloStatus } from '../components/graficos/StatusMeta';
import { useAuth } from '../lib/auth';
import { baixarCSV } from '../lib/csv';
import { listarCras, listarTipos } from '../lib/dados';
import { buscarDesempenhoMetas, buscarResumoEquipe, buscarResumoMensal, mensagemErroGestao } from '../lib/dadosGestao';
import { formatarDataHora, hojeISO } from '../lib/datas';
import { formatarDuracao } from '../lib/duracao';
import { ROTULO_INDICADOR, alvoMesAjustado, formatarDecimal, formatarPercentual, nomeMes, numero, rotuloAlvoMeta } from '../lib/gestao';
import {
  csvRelatorioMensal,
  formatarVariacao,
  lerParametrosRelatorio,
  montarRelatorioMensal,
  nomeArquivoRelatorio,
  somarMeses,
  tempoMedioSeg,
  textoAusencias,
  variacao,
  type Comparacao,
  type Numeros,
} from '../lib/relatorioMensal';
import type { Cras, LinhaDesempenhoMeta, LinhaResumoEquipe, LinhaResumoMensal } from '../lib/types';

export const MUNICIPIO = 'Município de Carnaubal-CE';
export const SECRETARIA = 'Secretaria Municipal de Assistência Social';

const inteiro = (n: number | null | undefined) => (n === null || n === undefined ? '—' : n.toLocaleString('pt-BR'));
const capitalizar = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

interface Dados {
  linhas: LinhaResumoMensal[];
  equipe: LinhaResumoEquipe[];
  anexo: LinhaDesempenhoMeta[];
}

/** Células "mês | anterior | variação | ano anterior | variação" para uma medida. */
function CelulasComparativo({ c, campo }: { c: Comparacao; campo: keyof Numeros }) {
  const a = c.atual?.[campo] ?? 0;
  const p = c.anterior ? c.anterior[campo] : null;
  const y = c.anoAnterior ? c.anoAnterior[campo] : null;
  return (
    <>
      <td className="num">{inteiro(a)}</td>
      <td className="num">{inteiro(p)}</td>
      <td className="num">{formatarVariacao(variacao(a, p))}</td>
      <td className="num">{inteiro(y)}</td>
      <td className="num">{formatarVariacao(variacao(a, y))}</td>
    </>
  );
}

/**
 * Relatório Mensal para a Secretaria (#/gestao/relatorio-mensal?mes=AAAA-MM&cras=<uuid|todos>&anexo=0|1), G-E4.
 * Só agregados (resumo_mensal / resumo_mensal_equipe); o anexo opcional por servidor usa desempenho_metas.
 * "Observações da gestão" são digitadas na hora e NÃO são gravadas.
 */
export default function RelatorioMensal() {
  const { perfil } = useAuth();
  const admin = perfil?.papel === 'admin';
  const [busca, setBusca] = useSearchParams();
  const hoje = hojeISO();
  const crasForcado = admin ? null : perfil?.cras_id ?? null;
  const params = lerParametrosRelatorio(busca, hoje, crasForcado);
  const [crasLista, setCrasLista] = useState<Cras[]>([]);
  const [nomesTipos, setNomesTipos] = useState<Map<number, string>>(new Map());
  const [dados, setDados] = useState<Dados | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [observacoes, setObservacoes] = useState('');
  const emitidoEm = useMemo(() => formatarDataHora(new Date().toISOString()), []);

  useEffect(() => {
    listarCras(true).then(setCrasLista).catch(() => setCrasLista([]));
  }, []);

  useEffect(() => {
    if (!perfil) return;
    if (!admin && !crasForcado) {
      setErro('Seu perfil não está vinculado a um CRAS.');
      return;
    }
    let vivo = true;
    setCarregando(true);
    setErro(null);
    const fimMes = somarMeses(params.mes, 1);
    const ultimoDia = new Date(`${fimMes}T12:00:00`);
    ultimoDia.setDate(ultimoDia.getDate() - 1);
    const fim = ultimoDia.toISOString().slice(0, 10) > hoje ? hoje : ultimoDia.toISOString().slice(0, 10);
    Promise.all([
      buscarResumoMensal(params.mes, params.cras),
      buscarResumoEquipe(params.mes, params.cras),
      params.anexo ? buscarDesempenhoMetas({ inicio: params.mes, fim, cras: params.cras, funcionario: null }) : Promise.resolve([]),
      params.anexo ? listarTipos(true).catch(() => []) : Promise.resolve([]),
    ])
      .then(([linhas, equipe, anexo, tipos]) => {
        if (!vivo) return;
        setDados({ linhas, equipe, anexo });
        if (tipos.length) setNomesTipos(new Map(tipos.map((t) => [t.id, t.descricao])));
      })
      .catch((e) => vivo && setErro(`Não foi possível montar o relatório. ${mensagemErroGestao(e)}`))
      .finally(() => vivo && setCarregando(false));
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [perfil?.id, params.mes, params.cras, params.anexo]);

  const rel = useMemo(() => (dados ? montarRelatorioMensal(dados.linhas, dados.equipe, params.mes) : null), [dados, params.mes]);
  const nomeCras = params.cras ? crasLista.find((c) => c.id === params.cras)?.nome ?? null : null;
  const rotuloCras = params.cras ? nomeCras ?? 'CRAS' : 'Todos os CRAS';
  const atual = rel?.total.atual ?? null;
  const tm = tempoMedioSeg(atual);
  const ausencias = rel ? textoAusencias(rel.equipe.ausenciasPorCategoria) : null;

  const meses = useMemo(() => {
    const lista: string[] = [];
    const atualMes = `${hoje.slice(0, 7)}-01`;
    for (let i = 0; i < 25; i++) lista.push(somarMeses(atualMes, -i));
    return lista;
  }, [hoje]);

  function mudar(m: Partial<{ mes: string; cras: string; anexo: boolean }>) {
    const p = new URLSearchParams({
      mes: (m.mes ?? params.mes).slice(0, 7),
      cras: m.cras ?? (params.cras ?? 'todos'),
      anexo: (m.anexo ?? params.anexo) ? '1' : '0',
    });
    setBusca(p, { replace: true });
  }

  if (!perfil) return null;

  return (
    <article className="cartao relatorio relatorio-mensal" aria-labelledby="titulo-relatorio-mensal">
      <div className="nao-imprimir">
        <form className="filtros" onSubmit={(e) => e.preventDefault()} aria-label="Opções do relatório">
          <div className="campo">
            <label htmlFor="rm-mes">Mês de referência</label>
            <select id="rm-mes" value={params.mes} onChange={(e) => mudar({ mes: e.target.value })}>
              {meses.map((m) => (
                <option key={m} value={m}>{capitalizar(nomeMes(m))}</option>
              ))}
            </select>
          </div>
          <div className="campo">
            <label htmlFor="rm-cras">CRAS</label>
            {admin ? (
              <select id="rm-cras" value={params.cras ?? 'todos'} onChange={(e) => mudar({ cras: e.target.value })}>
                <option value="todos">Todos (relatório municipal)</option>
                {crasLista.map((c) => (
                  <option key={c.id} value={c.id}>{c.nome}{c.ativo ? '' : ' (inativo)'}</option>
                ))}
              </select>
            ) : (
              <input id="rm-cras" type="text" value={nomeCras ?? 'Meu CRAS'} readOnly />
            )}
          </div>
          <div className="campo campo-check">
            <input id="rm-anexo" type="checkbox" checked={params.anexo} onChange={(e) => mudar({ anexo: e.target.checked })} />
            <label htmlFor="rm-anexo">Incluir anexo de desempenho por servidor</label>
          </div>
        </form>
        <div className="campo">
          <label htmlFor="rm-obs">Observações da gestão (opcional; não são gravadas)</label>
          <textarea
            id="rm-obs"
            rows={3}
            maxLength={1500}
            value={observacoes}
            onChange={(e) => setObservacoes(e.target.value)}
            placeholder="Ex.: mutirão de revisão cadastral em 15/12."
          />
          <small className="texto-suave">Não escreva nome, NIS, CPF ou endereço de famílias.</small>
        </div>
        <div className="acoes">
          <button type="button" className="botao botao-primario" onClick={() => window.print()} disabled={!rel || carregando}>
            Imprimir / Salvar PDF
          </button>
          <button
            type="button"
            className="botao"
            disabled={!rel || carregando}
            onClick={() => rel && baixarCSV(nomeArquivoRelatorio(params.mes, nomeCras), csvRelatorioMensal(rel, rotuloCras))}
          >
            Baixar CSV
          </button>
          <Link className="botao" to="/gestao">Voltar para Gestão</Link>
        </div>
      </div>

      <header className="relatorio-cabecalho">
        <p className="relatorio-orgao">{MUNICIPIO} · {SECRETARIA}</p>
        <h2 id="titulo-relatorio-mensal">Relatório mensal de atendimentos do CadÚnico — {nomeMes(params.mes)}</h2>
        <dl className="relatorio-dados">
          <div><dt>CRAS</dt><dd>{rotuloCras}</dd></div>
          <div><dt>Mês de referência</dt><dd>{capitalizar(nomeMes(params.mes))}</dd></div>
          <div><dt>Emitido em</dt><dd>{emitidoEm} por {perfil.nome}</dd></div>
        </dl>
      </header>

      {erro && <Mensagem msg={{ tipo: 'erro', texto: erro }} />}
      {carregando && !rel && <Carregando texto="Montando relatório…" />}

      {rel && (
        <div className={carregando ? 'recarregando' : undefined} aria-busy={carregando || undefined}>
          {!rel.temDados && <p className="aviso-info">Não há atendimentos registrados neste mês para o filtro escolhido.</p>}

          <section className="rm-secao" aria-labelledby="rm-resumo">
            <h3 id="rm-resumo">Resumo do mês</h3>
            <dl className="rm-quadro">
              <div><dt>Atendimentos</dt><dd>{inteiro(atual?.atendimentos ?? 0)}</dd></div>
              <div><dt>Famílias distintas atendidas</dt><dd>{inteiro(atual?.familias ?? 0)}</dd></div>
              <div><dt>Tempo médio por atendimento</dt><dd>{tm === null ? '—' : formatarDuracao(tm)}</dd></div>
              <div><dt>Servidores</dt><dd>{inteiro(rel.equipe.servidores)}</dd></div>
              <div><dt>Dias de ausência da equipe</dt><dd>{formatarDecimal(rel.equipe.diasAusencia)}</dd></div>
            </dl>
            <p className="texto-pequeno texto-suave">
              Famílias distintas: contadas pelo código familiar ou, sem ele, pelo NIS ({inteiro(atual?.semIdentificacao ?? 0)} atendimento(s) sem
              identificação não entram). Tempo médio: só atendimentos cronometrados ({inteiro(atual?.comTempo ?? 0)}).
              {ausencias ? ` Ausências: ${ausencias}.` : ''}
            </p>
          </section>

          <section className="rm-secao" aria-labelledby="rm-comparativo">
            <h3 id="rm-comparativo">Comparativo</h3>
            <div className="tabela-rolagem">
              <table className="tabela tabela-compacta">
                <thead>
                  <tr>
                    <th scope="col">Medida</th>
                    <th scope="col" className="num">{capitalizar(nomeMes(rel.mes))}</th>
                    <th scope="col" className="num">{capitalizar(nomeMes(rel.mesAnterior))}</th>
                    <th scope="col" className="num">Variação</th>
                    <th scope="col" className="num">{capitalizar(nomeMes(rel.mesAnoAnterior))}</th>
                    <th scope="col" className="num">Variação</th>
                  </tr>
                </thead>
                <tbody>
                  <tr><th scope="row">Atendimentos</th><CelulasComparativo c={rel.total} campo="atendimentos" /></tr>
                  <tr><th scope="row">Famílias distintas</th><CelulasComparativo c={rel.total} campo="familias" /></tr>
                </tbody>
              </table>
            </div>
            <p className="texto-pequeno texto-suave">"—" = sem dados no mês de comparação.</p>
          </section>

          <section className="rm-secao" aria-labelledby="rm-grupos">
            <h3 id="rm-grupos">Atendimentos por grupo e tipo</h3>
            {rel.grupos.length === 0 ? (
              <p className="texto-suave">Nenhum atendimento no mês.</p>
            ) : (
              <div className="tabela-rolagem">
                <table className="tabela tabela-compacta">
                  <thead>
                    <tr>
                      <th scope="col">Grupo / tipo</th>
                      <th scope="col" className="num">Atendimentos</th>
                      <th scope="col" className="num">Famílias</th>
                      <th scope="col" className="num">Mês anterior</th>
                      <th scope="col" className="num">Variação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rel.grupos.map((g) => (
                      <GrupoLinhas key={g.grupo} g={g} />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="texto-pequeno texto-suave">Um atendimento com dois tipos do mesmo grupo conta uma vez no grupo e uma vez em cada tipo.</p>
          </section>

          <section className="rm-secao" aria-labelledby="rm-marcadores">
            <h3 id="rm-marcadores">Destaques pedidos pela Secretaria</h3>
            {rel.marcadores.length === 0 ? (
              <p className="texto-suave texto-pequeno">
                Nenhum tipo de atendimento marcado (BPC, TSEE etc.). O administrador marca os tipos em Administração → Tipos de atendimento.
              </p>
            ) : (
              <div className="tabela-rolagem">
                <table className="tabela tabela-compacta">
                  <thead>
                    <tr>
                      <th scope="col">Marcador</th>
                      <th scope="col" className="num">{capitalizar(nomeMes(rel.mes))}</th>
                      <th scope="col" className="num">Mês anterior</th>
                      <th scope="col" className="num">Variação</th>
                      <th scope="col" className="num">Ano anterior</th>
                      <th scope="col" className="num">Variação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rel.marcadores.map((m) => (
                      <tr key={m.marcador}>
                        <th scope="row">{m.marcador}</th>
                        <CelulasComparativo c={m} campo="atendimentos" />
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {!params.cras && rel.cras.length > 0 && (
            <section className="rm-secao" aria-labelledby="rm-cras">
              <h3 id="rm-cras">Por CRAS</h3>
              <div className="tabela-rolagem">
                <table className="tabela tabela-compacta">
                  <thead>
                    <tr>
                      <th scope="col">CRAS</th>
                      <th scope="col" className="num">Atendimentos</th>
                      <th scope="col" className="num">Famílias distintas</th>
                      <th scope="col" className="num">Servidores</th>
                      <th scope="col" className="num">Atendimentos por servidor-dia disponível</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rel.cras.map((c) => (
                      <tr key={c.crasId ?? 'sem'}>
                        <th scope="row">{c.crasNome}</th>
                        <td className="num">{inteiro(c.numeros?.atendimentos ?? 0)}</td>
                        <td className="num">{inteiro(c.numeros?.familias ?? 0)}</td>
                        <td className="num">{inteiro(c.servidores)}</td>
                        <td className="num">{c.porServidorDia === null ? '—' : formatarDecimal(c.porServidorDia, 2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="texto-pequeno texto-suave">A mesma família atendida em dois CRAS conta uma vez em cada CRAS e uma vez no total.</p>
            </section>
          )}

          <section className="rm-secao rm-duas-colunas" aria-label="Metas e qualidade">
            <div>
              <h3>Metas da equipe</h3>
              <dl className="rm-quadro rm-quadro-pequeno">
                <div><dt>Soma das metas ajustadas</dt><dd>{rel.equipe.metaAjustada > 0 ? formatarDecimal(rel.equipe.metaAjustada) : '—'}</dd></div>
                <div><dt>Realizado</dt><dd>{formatarDecimal(rel.equipe.realizadoMeta)}</dd></div>
                <div><dt>% da meta</dt><dd>{formatarPercentual(rel.equipe.pctMeta)}</dd></div>
              </dl>
              <p className="texto-pequeno texto-suave">Só metas de atendimentos de todos os tipos, ajustadas por feriados e ausências.</p>
            </div>
            <div>
              <h3>Qualidade dos registros</h3>
              <dl className="rm-quadro rm-quadro-pequeno">
                <div><dt>Correções aprovadas no mês</dt><dd>{inteiro(rel.equipe.correcoesAprovadas)}</dd></div>
                <div><dt>Correções pendentes na emissão</dt><dd>{inteiro(rel.equipe.correcoesPendentes)}</dd></div>
              </dl>
            </div>
          </section>

          {observacoes.trim() && (
            <section className="rm-secao" aria-labelledby="rm-obs-titulo">
              <h3 id="rm-obs-titulo">Observações da gestão</h3>
              <p className="rm-observacoes">{observacoes}</p>
            </section>
          )}

          {params.anexo && dados && (
            <section className="rm-secao rm-anexo" aria-labelledby="rm-anexo-titulo">
              <h3 id="rm-anexo-titulo">Anexo — desempenho por servidor</h3>
              {dados.anexo.length === 0 ? (
                <p className="texto-suave">Nenhuma meta definida neste mês.</p>
              ) : (
                <div className="tabela-rolagem">
                  <table className="tabela tabela-compacta">
                    <thead>
                      <tr>
                        <th scope="col">Servidor</th>
                        {!params.cras && <th scope="col">CRAS</th>}
                        <th scope="col">Meta</th>
                        <th scope="col" className="num">Dias disponíveis</th>
                        <th scope="col" className="num">Meta ajustada</th>
                        <th scope="col" className="num">Realizado</th>
                        <th scope="col">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...dados.anexo]
                        .sort((a, b) => a.funcionario_nome.localeCompare(b.funcionario_nome, 'pt-BR'))
                        .map((l) => (
                          <tr key={l.meta_id}>
                            <th scope="row">{l.funcionario_nome}</th>
                            {!params.cras && <td>{l.cras_nome ?? '—'}</td>}
                            <td>{l.indicador === 'horas' ? ROTULO_INDICADOR.horas : rotuloAlvoMeta(l, nomesTipos)}</td>
                            <td className="num">
                              {formatarDecimal(numero(l.dias_disponiveis_mes))}
                              {l.ausencias_resumo ? <small className="celula-detalhe">{l.ausencias_resumo}</small> : null}
                            </td>
                            <td className="num">{l.indicador === 'horas' ? 'Informativa' : formatarDecimal(alvoMesAjustado(l))}</td>
                            <td className="num">{formatarDecimal(numero(l.realizado))}</td>
                            <td><SeloStatus status={l.status} /></td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          <footer className="relatorio-rodape rm-rodape">
            <p>Dados sujeitos a correções posteriores aprovadas. Relatório com dados agregados; não contém nome, NIS ou endereço de famílias.</p>
            {params.anexo && <p>O anexo contém dados de servidores — uso interno (LGPD).</p>}
            <div className="rm-assinaturas">
              <div><span className="rm-linha" />Coordenação do CRAS</div>
              <div><span className="rm-linha" />Gestão municipal do CadÚnico</div>
            </div>
          </footer>
        </div>
      )}
    </article>
  );
}

function GrupoLinhas({ g }: { g: ReturnType<typeof montarRelatorioMensal>['grupos'][number] }) {
  const a = g.atual?.atendimentos ?? 0;
  const p = g.anterior ? g.anterior.atendimentos : null;
  return (
    <>
      <tr className="rm-grupo">
        <th scope="row">{g.grupo}</th>
        <td className="num">{inteiro(a)}</td>
        <td className="num">{inteiro(g.atual?.familias ?? 0)}</td>
        <td className="num">{inteiro(p)}</td>
        <td className="num">{formatarVariacao(variacao(a, p))}</td>
      </tr>
      {g.tipos
        .filter((t) => (t.atual?.atendimentos ?? 0) > 0)
        .map((t) => {
          const ta = t.atual?.atendimentos ?? 0;
          const tp = t.anterior ? t.anterior.atendimentos : null;
          return (
            <tr key={t.tipoId} className="rm-tipo">
              <th scope="row">{t.descricao}</th>
              <td className="num">{inteiro(ta)}</td>
              <td className="num">{inteiro(t.atual?.familias ?? 0)}</td>
              <td className="num">{inteiro(tp)}</td>
              <td className="num">{formatarVariacao(variacao(ta, tp))}</td>
            </tr>
          );
        })}
    </>
  );
}
