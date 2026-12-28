import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import Carregando from '../components/Carregando';
import Mensagem, { type MensagemEstado } from '../components/Mensagem';
import { SELECT_ATENDIMENTO, buscarTodos, listarCras, listarPerfis, nomesTipos } from '../lib/dados';
import { supabase, mensagemErro } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { fimMesISO, formatarData, formatarDataHoraSegundos, inicioMesISO } from '../lib/datas';
import { formatarDuracao } from '../lib/duracao';
import CampoData from '../components/CampoData';
import { agregar, resumoTempo, somaTotal, tempoPorChave, type Agregado } from '../lib/relatorio';
import { baixarCSV, gerarCSV } from '../lib/csv';
import type { AtendimentoDetalhado, Cras, LinhaRelatorio, Perfil } from '../lib/types';
import { formatarContato } from '../lib/perfil';

const LIMITE_DETALHE = 20000;

interface PropsTabela {
  titulo: string;
  itens: Agregado[];
  total: number;
  mostrarGrupo?: boolean;
  /** Tempo (segundos) de cada linha; omitido = sem coluna de tempo. */
  tempo?: (i: Agregado) => number;
  /** Tempo médio por atendimento (segundos) de cada linha; omitido = sem coluna. */
  media?: (i: Agregado) => number | null;
  tempoTotal?: number;
}

function TabelaTotais({ titulo, itens, total, mostrarGrupo, tempo, media, tempoTotal }: PropsTabela) {
  const maximo = Math.max(1, ...itens.map((i) => i.total));
  return (
    <div className="bloco-totais">
      <h3>{titulo}</h3>
      {itens.length === 0 ? (
        <p className="vazio">Sem dados no período.</p>
      ) : (
        <div className="tabela-rolagem">
          <table className="tabela">
            <thead>
              <tr>
                {mostrarGrupo && <th scope="col">Grupo</th>}
                <th scope="col">Descrição</th>
                <th scope="col" className="num">Total</th>
                {tempo && <th scope="col" className="num">Tempo</th>}
                {media && <th scope="col" className="num">Média</th>}
                <th scope="col" className="col-barra"><span className="sr-only">Proporção</span></th>
              </tr>
            </thead>
            <tbody>
              {itens.map((i) => (
                <tr key={i.chave}>
                  {mostrarGrupo && <td>{i.grupo}</td>}
                  <td>{i.rotulo}</td>
                  <td className="num">{i.total.toLocaleString('pt-BR')}</td>
                  {tempo && <td className="num">{formatarDuracao(tempo(i))}</td>}
                  {media && <td className="num">{formatarDuracao(media(i)) || '—'}</td>}
                  <td className="col-barra" aria-hidden="true">
                    <span className="barra" style={{ width: `${(i.total / maximo) * 100}%` }} />
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                {mostrarGrupo && <td />}
                <th scope="row">Total</th>
                <td className="num"><strong>{total.toLocaleString('pt-BR')}</strong></td>
                {tempo && <td className="num">{tempoTotal !== undefined ? <strong>{formatarDuracao(tempoTotal)}</strong> : null}</td>}
                {media && <td />}
                <td className="col-barra" />
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
}

export default function Painel() {
  const { perfil } = useAuth();
  const admin = perfil?.papel === 'admin';
  const [inicio, setInicio] = useState(inicioMesISO());
  const [fim, setFim] = useState(fimMesISO());
  const [crasId, setCrasId] = useState<string>(admin ? '' : perfil?.cras_id ?? '');
  const [funcionarioId, setFuncionarioId] = useState<string>('');
  const [crasLista, setCrasLista] = useState<Cras[]>([]);
  const [funcionarios, setFuncionarios] = useState<Perfil[]>([]);
  const [linhas, setLinhas] = useState<LinhaRelatorio[]>([]);
  const [detalhe, setDetalhe] = useState<AtendimentoDetalhado[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [msg, setMsg] = useState<MensagemEstado | null>(null);
  const [consultado, setConsultado] = useState(false);

  useEffect(() => {
    listarCras(true).then(setCrasLista).catch(() => setCrasLista([]));
  }, []);

  useEffect(() => {
    setFuncionarioId('');
    listarPerfis(crasId || null)
      .then(setFuncionarios)
      .catch(() => setFuncionarios([]));
  }, [crasId]);

  const consultar = useCallback(async () => {
    setMsg(null);
    if (!inicio || !fim || inicio > fim) {
      setMsg({ tipo: 'erro', texto: 'Período inválido: a data inicial deve ser menor ou igual à final.' });
      return;
    }
    setCarregando(true);
    try {
      const pCras = admin ? crasId || null : perfil?.cras_id ?? null;
      const pFunc = funcionarioId || null;
      const rpc = supabase.rpc('relatorio_atendimentos', {
        p_inicio: inicio,
        p_fim: fim,
        p_cras: pCras,
        p_funcionario: pFunc,
      });
      const det = buscarTodos<AtendimentoDetalhado>((de, ate) => {
        let q = supabase
          .from('atendimentos')
          .select(`${SELECT_ATENDIMENTO}, perfis(nome), cras(nome)`)
          .gte('data', inicio)
          .lte('data', fim);
        if (pCras) q = q.eq('cras_id', pCras);
        if (pFunc) q = q.eq('funcionario_id', pFunc);
        return q.order('data', { ascending: false }).order('created_at', { ascending: false }).range(de, ate);
      }, LIMITE_DETALHE);
      const [{ data, error }, lista] = await Promise.all([rpc, det]);
      if (error) throw error;
      setLinhas((data ?? []) as LinhaRelatorio[]);
      setDetalhe(lista);
      setConsultado(true);
      if (lista.length >= LIMITE_DETALHE)
        setMsg({ tipo: 'info', texto: `A lista detalhada foi limitada a ${LIMITE_DETALHE} registros. Reduza o período.` });
    } catch (e) {
      setMsg({ tipo: 'erro', texto: `Não foi possível gerar o relatório. ${mensagemErro(e)}` });
    } finally {
      setCarregando(false);
    }
  }, [admin, crasId, perfil, funcionarioId, inicio, fim]);

  useEffect(() => {
    void consultar();
    // Consulta inicial apenas; depois o usuário usa o botão.
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const porTipo = useMemo(() => agregar(linhas, (l) => String(l.tipo_id), (l) => l.descricao, (l) => l.grupo), [linhas]);
  const porFuncionario = useMemo(() => agregar(linhas, (l) => l.funcionario_id, (l) => l.funcionario_nome), [linhas]);
  const porCras = useMemo(() => agregar(linhas, (l) => l.cras_id, (l) => l.cras_nome), [linhas]);
  const total = useMemo(() => somaTotal(linhas), [linhas]);
  // Tempo por atendimento (cada atendimento conta uma vez, mesmo com vários tipos).
  const tempo = useMemo(() => resumoTempo(detalhe), [detalhe]);
  const tempoFunc = useMemo(() => tempoPorChave(detalhe, (a) => a.funcionario_id), [detalhe]);
  const tempoCras = useMemo(() => tempoPorChave(detalhe, (a) => a.cras_id), [detalhe]);
  const detalheCompleto = detalhe.length < LIMITE_DETALHE;

  function enviar(e: FormEvent) {
    e.preventDefault();
    void consultar();
  }

  const sufixo = `${inicio}_a_${fim}`;

  function exportarDetalhe() {
    const dados = detalhe.map((a) => ({
      data: formatarData(a.data),
      cras: a.cras?.nome ?? '',
      funcionario: a.perfis?.nome ?? '',
      nis: a.nis ?? '',
      codigo_familiar: a.codigo_familiar ?? '',
      nome_rf: a.nome_rf,
      tipos: nomesTipos(a).join(' | '),
      inicio: formatarDataHoraSegundos(a.inicio_em),
      fim: formatarDataHoraSegundos(a.fim_em),
      duracao: formatarDuracao(a.duracao_segundos),
      endereco: a.endereco ?? '',
      referencia: a.referencia ?? '',
      contato: a.contato ?? '',
      observacoes: a.observacoes ?? '',
      acoes_realizadas: a.acoes_realizadas ?? '',
    }));
    baixarCSV(
      `atendimentos_${sufixo}.csv`,
      gerarCSV(dados, [
        { chave: 'data', titulo: 'Data' },
        { chave: 'cras', titulo: 'CRAS' },
        { chave: 'funcionario', titulo: 'Funcionário' },
        { chave: 'nis', titulo: 'NIS' },
        { chave: 'codigo_familiar', titulo: 'Código familiar' },
        { chave: 'nome_rf', titulo: 'Nome RF' },
        { chave: 'tipos', titulo: 'Tipos de atendimento' },
        { chave: 'inicio', titulo: 'Início' },
        { chave: 'fim', titulo: 'Fim' },
        { chave: 'duracao', titulo: 'Duração (hh:mm:ss)' },
        { chave: 'endereco', titulo: 'Endereço' },
        { chave: 'referencia', titulo: 'Referência' },
        { chave: 'contato', titulo: 'Contato' },
        { chave: 'observacoes', titulo: 'Observações' },
        { chave: 'acoes_realizadas', titulo: 'Ações realizadas' },
      ]),
    );
  }

  function exportarResumo() {
    baixarCSV(
      `resumo_${sufixo}.csv`,
      gerarCSV(
        linhas.map((l) => ({ ...l, tempo: formatarDuracao(l.tempo_total_segundos ?? 0) })),
        [
        { chave: 'cras_nome', titulo: 'CRAS' },
        { chave: 'funcionario_nome', titulo: 'Funcionário' },
        { chave: 'grupo', titulo: 'Grupo' },
        { chave: 'descricao', titulo: 'Tipo de atendimento' },
        { chave: 'total', titulo: 'Total' },
        { chave: 'tempo', titulo: 'Tempo (hh:mm:ss, soma por tipo)' },
      ]),
    );
  }

  const crasFixo = crasLista.find((c) => c.id === perfil?.cras_id)?.nome ?? 'Meu CRAS';

  return (
    <section className="cartao" aria-labelledby="titulo-painel">
      <h2 id="titulo-painel">Painel de atendimentos</h2>

      <form className="filtros" onSubmit={enviar}>
        <CampoData id="p-inicio" rotulo="De" obrigatorio valor={inicio} onChange={setInicio} />
        <CampoData id="p-fim" rotulo="Até" obrigatorio valor={fim} onChange={setFim} />
        <div className="campo">
          <label htmlFor="p-cras">CRAS</label>
          {admin ? (
            <select id="p-cras" value={crasId} onChange={(e) => setCrasId(e.target.value)}>
              <option value="">Todos</option>
              {crasLista.map((c) => (
                <option key={c.id} value={c.id}>{c.nome}{c.ativo ? '' : ' (inativo)'}</option>
              ))}
            </select>
          ) : (
            <input id="p-cras" type="text" value={crasFixo} readOnly />
          )}
        </div>
        <div className="campo">
          <label htmlFor="p-func">Funcionário</label>
          <select id="p-func" value={funcionarioId} onChange={(e) => setFuncionarioId(e.target.value)}>
            <option value="">Todos</option>
            {funcionarios.map((f) => (
              <option key={f.id} value={f.id}>{f.nome}{f.ativo ? '' : ' (inativo)'}</option>
            ))}
          </select>
        </div>
        <button type="submit" className="botao botao-primario" disabled={carregando}>
          {carregando ? 'Consultando…' : 'Atualizar'}
        </button>
      </form>

      <Mensagem msg={msg} onFechar={() => setMsg(null)} />

      {carregando && <Carregando texto="Gerando relatório…" />}

      {consultado && !carregando && (
        <>
          <div className="resumo">
            <div className="resumo-item">
              <span className="resumo-numero">{detalhe.length.toLocaleString('pt-BR')}</span>
              <span className="resumo-rotulo">atendimentos no período</span>
            </div>
            <div className="resumo-item">
              <span className="resumo-numero">{total.toLocaleString('pt-BR')}</span>
              <span className="resumo-rotulo">tipos apontados (total geral)</span>
            </div>
            <div className="resumo-item">
              <span className="resumo-numero">{porFuncionario.length}</span>
              <span className="resumo-rotulo">funcionário(s) com registros</span>
            </div>
            <div className="resumo-item">
              <span className="resumo-numero">{formatarDuracao(tempo.totalSegundos)}</span>
              <span className="resumo-rotulo">tempo total registrado</span>
            </div>
            <div className="resumo-item">
              <span className="resumo-numero">{tempo.comTempo ? formatarDuracao(tempo.mediaSegundos) : '—'}</span>
              <span className="resumo-rotulo">tempo médio por atendimento ({tempo.comTempo.toLocaleString('pt-BR')} com tempo registrado)</span>
            </div>
          </div>
          <p className="texto-suave texto-pequeno">
            Um atendimento pode ter mais de um tipo; por isso o total de tipos pode ser maior que o de atendimentos.
            Na tabela por tipo, o tempo de um atendimento com vários tipos é contado em cada um deles (a soma das linhas
            pode passar do tempo total). O tempo total, o médio e os tempos por funcionário/CRAS contam cada atendimento uma única vez.
            Atendimentos registrados antes do cronômetro não têm tempo.
            {!detalheCompleto && ' Atenção: a lista detalhada foi limitada, então os tempos podem estar incompletos.'}
          </p>

          <div className="acoes">
            <button type="button" className="botao" onClick={exportarDetalhe} disabled={detalhe.length === 0}>
              Exportar atendimentos (CSV)
            </button>
            <button type="button" className="botao" onClick={exportarResumo} disabled={linhas.length === 0}>
              Exportar resumo (CSV)
            </button>
          </div>

          <div className="grade-totais">
            <TabelaTotais titulo="Totais por tipo de atendimento" itens={porTipo} total={total} mostrarGrupo tempo={(i) => i.tempo} />
            <TabelaTotais
              titulo="Totais por funcionário"
              itens={porFuncionario}
              total={total}
              tempo={(i) => tempoFunc.get(i.chave)?.totalSegundos ?? 0}
              media={(i) => (tempoFunc.get(i.chave)?.comTempo ? tempoFunc.get(i.chave)!.mediaSegundos : null)}
              tempoTotal={tempo.totalSegundos}
            />
            {admin && !crasId && <TabelaTotais
                titulo="Totais por CRAS"
                itens={porCras}
                total={total}
                tempo={(i) => tempoCras.get(i.chave)?.totalSegundos ?? 0}
                tempoTotal={tempo.totalSegundos}
              />}
          </div>

          <h3>Lista detalhada</h3>
          {detalhe.length === 0 ? (
            <p className="vazio">Nenhum atendimento no período.</p>
          ) : (
            <div className="tabela-rolagem">
              <table className="tabela tabela-detalhe">
                <thead>
                  <tr>
                    <th scope="col">Data</th>
                    {admin && <th scope="col">CRAS</th>}
                    <th scope="col">Funcionário</th>
                    <th scope="col">Nome RF</th>
                    <th scope="col">NIS</th>
                    <th scope="col">Tipos</th>
                    <th scope="col">Contato</th>
                    <th scope="col" className="num">Duração</th>
                  </tr>
                </thead>
                <tbody>
                  {detalhe.map((a) => (
                    <tr key={a.id}>
                      <td>{formatarData(a.data)}</td>
                      {admin && <td>{a.cras?.nome}</td>}
                      <td>{a.perfis?.nome}</td>
                      <td>{a.nome_rf}</td>
                      <td>{a.nis}</td>
                      <td>{nomesTipos(a).join('; ')}</td>
                      <td>{formatarContato(a.contato)}</td>
                      <td className="num">{formatarDuracao(a.duracao_segundos)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
