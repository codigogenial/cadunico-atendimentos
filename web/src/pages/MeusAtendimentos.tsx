import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import Carregando from '../components/Carregando';
import Mensagem, { type MensagemEstado } from '../components/Mensagem';
import CampoData from '../components/CampoData';
import FormCorrecao from '../components/FormCorrecao';
import { SELECT_ATENDIMENTO, nomesTipos, solicitacoesDosAtendimentos } from '../lib/dados';
import { supabase, mensagemErro } from '../lib/supabase';
import { ehAdmin, useAuth } from '../lib/auth';
import { formatarData, formatarDataHora, hojeISO } from '../lib/datas';
import { formatarDuracao } from '../lib/duracao';
import BadgeStatus from '../components/BadgeStatus';
import { ROTULO_TIPO_CORRECAO, ultimaPorAtendimento } from '../lib/correcoes';
import type { AtendimentoDetalhado, SolicitacaoCorrecao } from '../lib/types';
import { formatarContato } from '../lib/perfil';

export default function MeusAtendimentos() {
  const { perfil } = useAuth();
  const admin = ehAdmin(perfil);
  const location = useLocation();
  const navigate = useNavigate();
  const estado = (location.state ?? {}) as { aviso?: string; data?: string };
  const [data, setData] = useState<string>(estado.data ?? hojeISO());
  const [lista, setLista] = useState<AtendimentoDetalhado[]>([]);
  const [solicitacoes, setSolicitacoes] = useState<Map<string, SolicitacaoCorrecao>>(new Map());
  const [carregando, setCarregando] = useState(true);
  const [corrigindo, setCorrigindo] = useState<string | null>(null);
  const [msg, setMsg] = useState<MensagemEstado | null>(estado.aviso ? { tipo: 'sucesso', texto: estado.aviso } : null);

  useEffect(() => {
    // Limpa o aviso do histórico para não reaparecer ao recarregar.
    if (estado.aviso) navigate('.', { replace: true, state: null });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const carregar = useCallback(async () => {
    if (!perfil || !data) return;
    setCarregando(true);
    const { data: linhas, error } = await supabase
      .from('atendimentos')
      .select(SELECT_ATENDIMENTO)
      .eq('funcionario_id', perfil.id)
      .eq('data', data)
      .order('created_at', { ascending: false });
    if (error) {
      setMsg({ tipo: 'erro', texto: `Não foi possível carregar os atendimentos. ${mensagemErro(error)}` });
      setLista([]);
      setSolicitacoes(new Map());
    } else {
      const atendimentos = (linhas ?? []) as unknown as AtendimentoDetalhado[];
      setLista(atendimentos);
      try {
        setSolicitacoes(ultimaPorAtendimento(await solicitacoesDosAtendimentos(atendimentos.map((a) => a.id))));
      } catch (e) {
        setSolicitacoes(new Map());
        setMsg({ tipo: 'erro', texto: `Não foi possível carregar as solicitações de correção. ${mensagemErro(e)}` });
      }
    }
    setCarregando(false);
  }, [perfil, data]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const hoje = hojeISO();
  const totalTipos = lista.reduce((s, a) => s + (a.atendimento_tipos?.length ?? 0), 0);
  const tempoTotal = lista.reduce((s, a) => s + (a.duracao_segundos ?? 0), 0);

  return (
    <section className="cartao" aria-labelledby="titulo-meus">
      <div className="titulo-com-acao">
        <h2 id="titulo-meus">Meus atendimentos</h2>
        <Link className="botao botao-primario" to="/novo">+ Novo atendimento</Link>
      </div>

      <Mensagem msg={msg} onFechar={() => setMsg(null)} />

      <div className="filtros">
        <CampoData id="filtro-data" rotulo="Data" valor={data} max={hoje} onChange={(iso) => iso && setData(iso)} />
        {data !== hoje && (
          <button type="button" className="botao" onClick={() => setData(hoje)}>Hoje</button>
        )}
      </div>

      <div className="resumo" aria-live="polite">
        <div className="resumo-item">
          <span className="resumo-numero">{lista.length}</span>
          <span className="resumo-rotulo">atendimento(s) em {formatarData(data)}</span>
        </div>
        <div className="resumo-item">
          <span className="resumo-numero">{totalTipos}</span>
          <span className="resumo-rotulo">tipo(s) apontado(s)</span>
        </div>
        <div className="resumo-item">
          <span className="resumo-numero">{formatarDuracao(tempoTotal)}</span>
          <span className="resumo-rotulo">tempo registrado no dia</span>
        </div>
      </div>

      {carregando ? (
        <Carregando />
      ) : lista.length === 0 ? (
        <p className="vazio">Nenhum atendimento registrado nesta data.</p>
      ) : (
        <ul className="lista-atendimentos">
          {lista.map((a) => {
            const sol = solicitacoes.get(a.id);
            const pendente = sol?.status === 'pendente';
            return (
              <li key={a.id} className="item-atendimento">
                <div className="item-cabecalho">
                  <strong>{a.nome_rf}</strong>
                  <span className="texto-suave texto-pequeno">registrado em {formatarDataHora(a.created_at)}</span>
                </div>
                <dl className="item-dados">
                  {a.nis && (<><dt>NIS</dt><dd>{a.nis}</dd></>)}
                  {a.codigo_familiar && (<><dt>Cód. familiar</dt><dd>{a.codigo_familiar}</dd></>)}
                  {a.contato && (<><dt>Contato</dt><dd>{formatarContato(a.contato)}</dd></>)}
                  {a.duracao_segundos !== null && a.duracao_segundos !== undefined && (
                    <><dt>Tempo gasto</dt><dd>{formatarDuracao(a.duracao_segundos)}</dd></>
                  )}
                </dl>
                <div className="chips chips-leitura">
                  {nomesTipos(a).map((t) => <span key={t} className="chip chip-leitura">{t}</span>)}
                </div>
                {sol && (
                  <p className="item-correcao texto-pequeno">
                    Correção ({ROTULO_TIPO_CORRECAO[sol.tipo] ?? sol.tipo}) solicitada em {formatarDataHora(sol.created_at)}:{' '}
                    <BadgeStatus status={sol.status} />
                    {sol.resposta && <span className="texto-suave"> — resposta: {sol.resposta}</span>}
                  </p>
                )}
                <div className="item-acoes">
                  {admin ? (
                    <Link to={`/atendimento/${a.id}`} className="botao botao-pequeno" aria-label={`Editar atendimento de ${a.nome_rf}`}>
                      Editar
                    </Link>
                  ) : (
                    corrigindo !== a.id && (
                      <button
                        type="button"
                        className="botao botao-pequeno"
                        disabled={pendente}
                        title={pendente ? 'Já existe uma solicitação pendente para este atendimento.' : undefined}
                        aria-label={
                          pendente
                            ? `Correção pendente para o atendimento de ${a.nome_rf}`
                            : `Solicitar correção do atendimento de ${a.nome_rf}`
                        }
                        onClick={() => setCorrigindo(a.id)}
                      >
                        {pendente ? 'Correção pendente' : 'Solicitar correção'}
                      </button>
                    )
                  )}
                </div>
                {corrigindo === a.id && (
                  <FormCorrecao
                    atendimento={a}
                    onCancelar={() => setCorrigindo(null)}
                    onEnviado={() => {
                      setCorrigindo(null);
                      setMsg({ tipo: 'sucesso', texto: 'Solicitação de correção enviada. Acompanhe em "Minhas solicitações".' });
                      void carregar();
                    }}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
