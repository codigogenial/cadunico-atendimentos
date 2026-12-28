import { useCallback, useEffect, useState } from 'react';
import Carregando from '../components/Carregando';
import Mensagem, { type MensagemEstado } from '../components/Mensagem';
import BadgeStatus from '../components/BadgeStatus';
import {
  atendimentosPorIds,
  avisarCorrecoesAlteradas,
  contarSolicitacoesPorStatus,
  listarSolicitacoes,
  listarTipos,
  nomesPerfis,
  revisarCorrecao,
} from '../lib/dados';
import { mensagemErro } from '../lib/supabase';
import { formatarData, formatarDataHora } from '../lib/datas';
import { formatarDuracao } from '../lib/duracao';
import { ROTULO_TIPO_CORRECAO, diferencas } from '../lib/correcoes';
import type { AtendimentoDetalhado, SolicitacaoCorrecao, StatusCorrecao } from '../lib/types';

const FILTROS: (StatusCorrecao | '')[] = ['pendente', 'aprovada', 'rejeitada', 'cancelada', ''];

interface Contexto {
  atendimentos: Map<string, AtendimentoDetalhado>;
  nomes: Map<string, string>;
  tipos: Map<number, string>;
}

function ItemCorrecao({
  s,
  ctx,
  onRevisado,
}: {
  s: SolicitacaoCorrecao;
  ctx: Contexto;
  onRevisado: (texto: string) => void;
}) {
  const [resposta, setResposta] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState<'aprovar' | 'rejeitar' | null>(null);
  const a = s.atendimento_id ? ctx.atendimentos.get(s.atendimento_id) ?? null : null;
  const snap = (s.snapshot ?? null) as Record<string, unknown> | null;
  const nomeTipo = (id: number) => ctx.tipos.get(id) ?? `Tipo ${id}`;
  const linhas = diferencas(s, a, nomeTipo);
  const pendente = s.status === 'pendente';
  const idResposta = `resposta-${s.id}`;
  const nomeRf = a?.nome_rf ?? (snap?.nome_rf as string | undefined);
  const dataAt = a?.data ?? (snap?.data as string | undefined);

  async function revisar(aprovar: boolean) {
    setErro(null);
    const texto = resposta.trim();
    if (!aprovar && texto.length === 0) {
      setErro('Para rejeitar, escreva a resposta explicando o motivo.');
      document.getElementById(idResposta)?.focus();
      return;
    }
    if (texto.length > 1000) {
      setErro('A resposta deve ter no máximo 1000 caracteres.');
      return;
    }
    const pergunta = aprovar
      ? s.tipo === 'exclusao'
        ? 'Aprovar a EXCLUSÃO deste atendimento? O registro será apagado definitivamente.'
        : 'Aprovar e aplicar as alterações neste atendimento?'
      : 'Rejeitar esta solicitação?';
    if (!window.confirm(pergunta)) return;
    setEnviando(aprovar ? 'aprovar' : 'rejeitar');
    try {
      await revisarCorrecao(s.id, aprovar, texto || null);
      avisarCorrecoesAlteradas();
      onRevisado(aprovar ? 'Solicitação aprovada e aplicada.' : 'Solicitação rejeitada.');
    } catch (e) {
      setErro(`Não foi possível concluir a revisão. ${mensagemErro(e)}`);
    } finally {
      setEnviando(null);
    }
  }

  return (
    <li className={`item-atendimento item-solicitacao status-${s.status}`}>
      <div className="item-cabecalho">
        <strong>
          {ROTULO_TIPO_CORRECAO[s.tipo] ?? s.tipo}
          {nomeRf ? ` — ${nomeRf}` : ''}
          {dataAt ? ` (${formatarData(dataAt)})` : ''}
        </strong>
        <BadgeStatus status={s.status} />
      </div>
      <dl className="item-dados">
        <dt>Solicitante</dt>
        <dd>{ctx.nomes.get(s.solicitante_id) ?? '—'}</dd>
        <dt>Solicitada em</dt>
        <dd>{formatarDataHora(s.created_at)}</dd>
        {a && (
          <>
            <dt>Atendimento</dt>
            <dd>
              {a.perfis?.nome ?? '—'}
              {a.cras?.nome ? ` · ${a.cras.nome}` : ''} · registrado em {formatarDataHora(a.created_at)}
              {a.duracao_segundos !== null && a.duracao_segundos !== undefined ? ` · tempo ${formatarDuracao(a.duracao_segundos)}` : ''}
            </dd>
          </>
        )}
        {!a && s.atendimento_id === null && (
          <>
            <dt>Atendimento</dt>
            <dd>Registro não existe mais (excluído).</dd>
          </>
        )}
        {!a && s.atendimento_id !== null && (
          <>
            <dt>Atendimento</dt>
            <dd>Não encontrado (pode ter sido excluído).</dd>
          </>
        )}
        <dt>Motivo</dt>
        <dd className="texto-quebra">{s.motivo}</dd>
        {s.resposta && (
          <>
            <dt>Resposta</dt>
            <dd className="texto-quebra">{s.resposta}</dd>
          </>
        )}
        {s.revisado_em && (
          <>
            <dt>Revisada em</dt>
            <dd>
              {formatarDataHora(s.revisado_em)}
              {s.revisor_id && ctx.nomes.get(s.revisor_id) ? ` por ${ctx.nomes.get(s.revisor_id)}` : ''}
            </dd>
          </>
        )}
      </dl>

      {s.tipo === 'exclusao' ? (
        <p className="aviso-exclusao">Pedido de exclusão do registro inteiro.</p>
      ) : linhas.length === 0 ? (
        <p className="texto-suave">Nenhuma alteração informada.</p>
      ) : (
        <div className="tabela-rolagem">
          <table className="tabela tabela-diferenca">
            <caption className="sr-only">Comparação entre o valor {pendente ? 'atual' : 'anterior'} e o proposto</caption>
            <thead>
              <tr>
                <th scope="col">Campo</th>
                <th scope="col">{pendente ? 'Atual' : 'Antes'}</th>
                <th scope="col">Proposto</th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((l) => (
                <tr key={l.chave}>
                  <th scope="row">{l.rotulo}</th>
                  <td className="valor-atual texto-quebra">{l.atual}</td>
                  <td className="valor-proposto texto-quebra">{l.proposto}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pendente && (
        <div className="revisao">
          <div className="campo">
            <label htmlFor={idResposta}>Resposta ao solicitante (obrigatória para rejeitar)</label>
            <textarea
              id={idResposta}
              rows={2}
              maxLength={1000}
              value={resposta}
              aria-invalid={erro ? true : undefined}
              aria-describedby={erro ? `erro-${idResposta}` : undefined}
              onChange={(e) => {
                setResposta(e.target.value);
                if (erro) setErro(null);
              }}
            />
            {erro && <p id={`erro-${idResposta}`} className="erro-campo" role="alert">{erro}</p>}
          </div>
          <div className="acoes">
            {/* Atendimento já excluído: o servidor recusa a aprovação; só resta rejeitar. */}
            {a ? (
              <button type="button" className="botao botao-secundario" disabled={enviando !== null} onClick={() => void revisar(true)}>
                {enviando === 'aprovar' ? 'Aprovando…' : 'Aprovar'}
              </button>
            ) : (
              <p className="texto-suave texto-pequeno">O atendimento não existe mais: rejeite a solicitação informando o motivo.</p>
            )}
            <button type="button" className="botao botao-perigo" disabled={enviando !== null} onClick={() => void revisar(false)}>
              {enviando === 'rejeitar' ? 'Rejeitando…' : 'Rejeitar'}
            </button>
          </div>
        </div>
      )}
    </li>
  );
}

/** Tela do admin: revisar solicitações de correção. */
export default function Correcoes() {
  const [status, setStatus] = useState<StatusCorrecao | ''>('pendente');
  const [lista, setLista] = useState<SolicitacaoCorrecao[]>([]);
  const [ctx, setCtx] = useState<Contexto>({ atendimentos: new Map(), nomes: new Map(), tipos: new Map() });
  const [carregando, setCarregando] = useState(true);
  const [msg, setMsg] = useState<MensagemEstado | null>(null);
  const [contagem, setContagem] = useState<Record<string, number> | null>(null);

  const carregar = useCallback(async (filtro: StatusCorrecao | '') => {
    setCarregando(true);
    try {
      contarSolicitacoesPorStatus().then(setContagem).catch(() => setContagem(null));
      const sols = await listarSolicitacoes(filtro || null);
      const [ats, nomes, tipos] = await Promise.all([
        atendimentosPorIds(sols.map((s) => s.atendimento_id ?? '')),
        nomesPerfis(sols.flatMap((s) => [s.solicitante_id, s.revisor_id ?? ''])),
        listarTipos(true),
      ]);
      setLista(sols);
      setCtx({
        atendimentos: new Map(ats.map((a) => [a.id, a])),
        nomes,
        tipos: new Map(tipos.map((t) => [t.id, t.descricao])),
      });
    } catch (e) {
      setLista([]);
      setMsg({ tipo: 'erro', texto: `Não foi possível carregar as solicitações. ${mensagemErro(e)}` });
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    void carregar(status);
  }, [carregar, status]);

  return (
    <section className="cartao" aria-labelledby="titulo-correcoes">
      <h2 id="titulo-correcoes">Correções solicitadas</h2>
      <div className="titulo-com-acao">
        <ul className="pilulas" aria-label="Filtrar por situação">
          {FILTROS.map((f) => (
            <li key={f || 'todas'}>
              <button type="button" className="pilula" aria-pressed={status === f} onClick={() => setStatus(f)}>
                {f ? (f === 'pendente' ? 'Pendentes' : f === 'aprovada' ? 'Aprovadas' : f === 'rejeitada' ? 'Rejeitadas' : 'Canceladas') : 'Todas'}
                {contagem && ' '}
                {contagem && <span className="pilula-numero">{contagem[f] ?? 0}</span>}
              </button>
            </li>
          ))}
        </ul>
        <button type="button" className="botao botao-pequeno" onClick={() => void carregar(status)} disabled={carregando}>
          Atualizar
        </button>
      </div>
      <Mensagem msg={msg} onFechar={() => setMsg(null)} />
      {carregando ? (
        <Carregando />
      ) : lista.length === 0 ? (
        <p className="vazio">{status === 'pendente' ? 'Nenhuma solicitação pendente.' : 'Nenhuma solicitação encontrada.'}</p>
      ) : (
        <ul className="lista-atendimentos">
          {lista.map((s) => (
            <ItemCorrecao
              key={s.id}
              s={s}
              ctx={ctx}
              onRevisado={(texto) => {
                setMsg({ tipo: 'sucesso', texto });
                void carregar(status);
              }}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
