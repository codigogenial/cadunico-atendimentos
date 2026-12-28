import { useCallback, useEffect, useState } from 'react';
import Carregando from '../components/Carregando';
import Mensagem, { type MensagemEstado } from '../components/Mensagem';
import BadgeStatus from '../components/BadgeStatus';
import { atendimentosPorIds, avisarCorrecoesAlteradas, cancelarCorrecao, listarTipos, minhasSolicitacoes } from '../lib/dados';
import { mensagemErro } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { formatarData, formatarDataHora } from '../lib/datas';
import { ROTULO_TIPO_CORRECAO, formatarValorCampo, rotuloCampo } from '../lib/correcoes';
import type { AtendimentoDetalhado, SolicitacaoCorrecao } from '../lib/types';

export default function MinhasSolicitacoes() {
  const { perfil } = useAuth();
  const [lista, setLista] = useState<SolicitacaoCorrecao[]>([]);
  const [atendimentos, setAtendimentos] = useState<Map<string, AtendimentoDetalhado>>(new Map());
  const [nomesTipos, setNomesTipos] = useState<Map<number, string>>(new Map());
  const [carregando, setCarregando] = useState(true);
  const [cancelando, setCancelando] = useState<string | null>(null);
  const [msg, setMsg] = useState<MensagemEstado | null>(null);

  const carregar = useCallback(async () => {
    if (!perfil) return;
    setCarregando(true);
    try {
      const sols = await minhasSolicitacoes(perfil.id);
      setLista(sols);
      const ats = await atendimentosPorIds(sols.map((s) => s.atendimento_id ?? ''));
      setAtendimentos(new Map(ats.map((a) => [a.id, a])));
      if (sols.some((s) => s.tipos_propostos && s.tipos_propostos.length > 0)) {
        // Nomes dos tipos propostos (P11). Falha aqui não impede mostrar a lista.
        try {
          const tipos = await listarTipos(true);
          setNomesTipos(new Map(tipos.map((t) => [t.id, t.descricao])));
        } catch {
          /* mostra "Tipo N" */
        }
      }
    } catch (e) {
      setMsg({ tipo: 'erro', texto: `Não foi possível carregar suas solicitações. ${mensagemErro(e)}` });
    } finally {
      setCarregando(false);
    }
  }, [perfil]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function cancelar(s: SolicitacaoCorrecao) {
    if (!window.confirm('Cancelar esta solicitação de correção?')) return;
    setCancelando(s.id);
    setMsg(null);
    try {
      await cancelarCorrecao(s.id);
      avisarCorrecoesAlteradas();
      setMsg({ tipo: 'sucesso', texto: 'Solicitação cancelada.' });
      await carregar();
    } catch (e) {
      setMsg({ tipo: 'erro', texto: `Não foi possível cancelar. ${mensagemErro(e)}` });
    } finally {
      setCancelando(null);
    }
  }

  return (
    <section className="cartao" aria-labelledby="titulo-minhas">
      <h2 id="titulo-minhas">Minhas solicitações de correção</h2>
      <p className="texto-suave texto-pequeno">
        Pedidos de alteração ou exclusão de atendimentos já salvos. Eles só valem depois da aprovação de um(a) administrador(a).
      </p>
      <Mensagem msg={msg} onFechar={() => setMsg(null)} />
      {carregando ? (
        <Carregando />
      ) : lista.length === 0 ? (
        <p className="vazio">Você ainda não fez nenhuma solicitação.</p>
      ) : (
        <ul className="lista-atendimentos">
          {lista.map((s) => {
            const a = s.atendimento_id ? atendimentos.get(s.atendimento_id) : undefined;
            const snap = s.snapshot as { nome_rf?: string; data?: string } | null | undefined;
            const nome = a?.nome_rf ?? snap?.nome_rf;
            const data = a?.data ?? snap?.data;
            return (
              <li key={s.id} className={`item-atendimento item-solicitacao status-${s.status}`}>
                <div className="item-cabecalho">
                  <strong>
                    {ROTULO_TIPO_CORRECAO[s.tipo] ?? s.tipo}
                    {nome ? ` — ${nome}` : ' — atendimento não disponível'}
                    {data ? ` (${formatarData(data)})` : ''}
                  </strong>
                  <BadgeStatus status={s.status} />
                </div>
                <dl className="item-dados">
                  <dt>Solicitada em</dt>
                  <dd>{formatarDataHora(s.created_at)}</dd>
                  <dt>Motivo</dt>
                  <dd className="texto-quebra">{s.motivo}</dd>
                  {s.dados_propostos && Object.keys(s.dados_propostos).length > 0 && (
                    <>
                      <dt>Alterações</dt>
                      <dd>
                        {Object.entries(s.dados_propostos)
                          .map(([k, v]) => `${rotuloCampo(k)}: ${formatarValorCampo(k, v)}`)
                          .join(' · ')}
                      </dd>
                    </>
                  )}
                  {s.tipos_propostos && (
                    <>
                      <dt>Tipos propostos</dt>
                      <dd>
                        {s.tipos_propostos.length === 0 ? (
                          'Nenhum tipo'
                        ) : (
                          <ul className="lista-simples">
                            {s.tipos_propostos
                              .map((id) => nomesTipos.get(Number(id)) ?? `Tipo ${id}`)
                              .sort((a, b) => a.localeCompare(b, 'pt-BR'))
                              .map((nome, i) => <li key={`${nome}-${i}`}>{nome}</li>)}
                          </ul>
                        )}
                      </dd>
                    </>
                  )}
                  {s.revisado_em && (
                    <>
                      <dt>Revisada em</dt>
                      <dd>{formatarDataHora(s.revisado_em)}</dd>
                    </>
                  )}
                  {s.resposta && (
                    <>
                      <dt>Resposta</dt>
                      <dd className="texto-quebra">{s.resposta}</dd>
                    </>
                  )}
                </dl>
                {s.status === 'pendente' && (
                  <div className="item-acoes">
                    <button
                      type="button"
                      className="botao botao-pequeno"
                      disabled={cancelando === s.id}
                      onClick={() => void cancelar(s)}
                    >
                      {cancelando === s.id ? 'Cancelando…' : 'Cancelar solicitação'}
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
