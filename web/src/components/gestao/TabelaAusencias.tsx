import { useCallback, useEffect, useMemo, useState } from 'react';
import Mensagem, { type MensagemEstado } from '../Mensagem';
import Avatar from '../Avatar';
import FormAusencia from './FormAusencia';
import { desativarAusencia, listarAusencias, mensagemErroGestao } from '../../lib/dadosGestao';
import { formatarData, hojeISO } from '../../lib/datas';
import { ROTULO_CATEGORIA, fimDoMes, inicioDoMes, mesAnterior, nomeMes, periodoEncerrado, proximoMes } from '../../lib/gestao';
import type { Ausencia, Cras, Perfil } from '../../lib/types';

interface Props {
  perfil: Perfil;
  perfis: Perfil[];
  crasLista: Cras[];
  /** CRAS do filtro da página (admin). */
  crasFiltro: string | null;
  mesInicial: string;
  onAlterado?: () => void;
}

/** Quem o usuário pode registrar: admin qualquer servidor com CRAS; coordenador o seu CRAS, exceto ele mesmo (Q3). */
export function podeRegistrarAusencia(usuario: Perfil, alvo: Pick<Perfil, 'id' | 'cras_id'> | undefined): boolean {
  if (!alvo) return false;
  if (usuario.papel === 'admin') return true;
  return usuario.papel === 'coordenador' && alvo.id !== usuario.id && !!usuario.cras_id && alvo.cras_id === usuario.cras_id;
}

/** Aba "Equipe e ausências" (G-E1): ausências do mês, registrar, editar e cancelar (= desativar). */
export default function TabelaAusencias({ perfil, perfis, crasLista, crasFiltro, mesInicial, onAlterado }: Props) {
  const admin = perfil.papel === 'admin';
  const hoje = hojeISO();
  const [mes, setMes] = useState(inicioDoMes(mesInicial));
  const [lista, setLista] = useState<Ausencia[] | null>(null);
  const [msg, setMsg] = useState<MensagemEstado | null>(null);
  const [editando, setEditando] = useState<Ausencia | 'nova' | null>(null);
  const [cancelando, setCancelando] = useState<string | null>(null);
  const [motivo, setMotivo] = useState('');
  const [salvando, setSalvando] = useState(false);

  const porId = useMemo(() => new Map(perfis.map((p) => [p.id, p])), [perfis]);
  const nomeCras = useCallback((id: string | null) => crasLista.find((c) => c.id === id)?.nome ?? '', [crasLista]);
  const elegiveis = useMemo(
    () => perfis.filter((p) => p.ativo && !!p.cras_id && podeRegistrarAusencia(perfil, p) && (!crasFiltro || p.cras_id === crasFiltro)).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')),
    [perfis, perfil, crasFiltro],
  );

  const carregar = useCallback(async () => {
    setLista(null);
    try {
      setLista(await listarAusencias(mes, fimDoMes(mes)));
    } catch (e) {
      setLista([]);
      setMsg({ tipo: 'erro', texto: `Não foi possível carregar as ausências. ${mensagemErroGestao(e)}` });
    }
  }, [mes]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const visiveis = useMemo(
    () =>
      (lista ?? [])
        .filter((a) => !crasFiltro || porId.get(a.funcionario_id)?.cras_id === crasFiltro)
        .sort((a, b) => a.inicio.localeCompare(b.inicio) || (porId.get(a.funcionario_id)?.nome ?? '').localeCompare(porId.get(b.funcionario_id)?.nome ?? '', 'pt-BR')),
    [lista, crasFiltro, porId],
  );

  function depoisDeGravar(texto: string) {
    setEditando(null);
    setCancelando(null);
    setMotivo('');
    setMsg({ tipo: 'sucesso', texto });
    void carregar();
    onAlterado?.();
  }

  async function cancelar(a: Ausencia) {
    const pedeMotivo = admin && periodoEncerrado('ausencia', a.inicio, hoje);
    if (pedeMotivo && (motivo.trim().length < 10 || motivo.trim().length > 500)) {
      setMsg({ tipo: 'erro', texto: 'Mês encerrado: informe o motivo do cancelamento (10 a 500 caracteres).' });
      return;
    }
    setSalvando(true);
    try {
      await desativarAusencia(a.id, pedeMotivo ? motivo : null);
      depoisDeGravar('Ausência cancelada. O registro continua no histórico.');
    } catch (e) {
      setMsg({ tipo: 'erro', texto: mensagemErroGestao(e) });
    } finally {
      setSalvando(false);
    }
  }

  return (
    <section className="cartao" aria-labelledby="titulo-ausencias">
      <div className="titulo-com-acao">
        <h2 id="titulo-ausencias">Equipe e ausências</h2>
        <div className="seletor-mes" role="group" aria-label="Mês das ausências">
          <button type="button" className="botao-icone" aria-label="Mês anterior" onClick={() => setMes(mesAnterior(mes))}>‹</button>
          <span className="seletor-mes-nome" aria-live="polite">{nomeMes(mes)}</span>
          <button type="button" className="botao-icone" aria-label="Próximo mês" onClick={() => setMes(proximoMes(mes))}>›</button>
        </div>
      </div>
      <p className="texto-suave texto-pequeno">
        Férias, atestados, licenças, capacitações e serviços externos reduzem os dias disponíveis e a meta ajustada de cada servidor.
        {admin
          ? ' Ausências de coordenadores são registradas somente pelo administrador.'
          : ' Você registra ausências das pessoas do seu CRAS; a sua própria ausência é registrada pelo administrador.'}{' '}
        Ausências e feriados podem ser corrigidos até o dia 5 do mês seguinte; depois, só pelo administrador, com motivo.
      </p>

      <Mensagem msg={msg} onFechar={() => setMsg(null)} />

      <div className="acoes">
        <button type="button" className="botao botao-primario" disabled={elegiveis.length === 0} onClick={() => { setCancelando(null); setEditando('nova'); }}>
          Registrar ausência
        </button>
      </div>

      {editando && (
        <FormAusencia
          key={editando === 'nova' ? 'nova' : editando.id}
          perfil={perfil}
          elegiveis={elegiveis}
          inicial={editando === 'nova' ? null : editando}
          hoje={hoje}
          nomeCras={nomeCras}
          onSalvo={depoisDeGravar}
          onCancelar={() => setEditando(null)}
        />
      )}

      {lista === null ? (
        <p className="texto-suave">Carregando ausências…</p>
      ) : visiveis.length === 0 ? (
        <p className="vazio">Nenhuma ausência registrada em {nomeMes(mes)}.</p>
      ) : (
        <div className="tabela-rolagem">
          <table className="tabela">
            <caption className="sr-only">Ausências de {nomeMes(mes)}</caption>
            <thead>
              <tr>
                <th scope="col">Servidor</th>
                <th scope="col">Período</th>
                <th scope="col">Categoria</th>
                <th scope="col">Observação</th>
                <th scope="col"><span className="sr-only">Ações</span></th>
              </tr>
            </thead>
            <tbody>
              {visiveis.map((a) => {
                const p = porId.get(a.funcionario_id);
                const nome = p?.nome ?? 'Servidor';
                const pode = podeRegistrarAusencia(perfil, p);
                const inteiraEncerrada = !admin && periodoEncerrado('ausencia', a.fim, hoje);
                const inicioEncerrado = !admin && periodoEncerrado('ausencia', a.inicio, hoje);
                const pedeMotivo = admin && periodoEncerrado('ausencia', a.inicio, hoje);
                return (
                  <tr key={a.id}>
                    <th scope="row" className="celula-pessoa">
                      <Avatar nome={nome} path={p?.avatar_path} tamanho="p" decorativo />
                      <span>
                        {nome}
                        {admin && p?.cras_id && <span className="texto-suave texto-pequeno bloco">{nomeCras(p.cras_id)}</span>}
                      </span>
                    </th>
                    <td>
                      {a.inicio === a.fim ? formatarData(a.inicio) : `${formatarData(a.inicio)} a ${formatarData(a.fim)}`}
                      {a.meio_periodo && <span className="texto-suave texto-pequeno bloco">meio período</span>}
                    </td>
                    <td>{ROTULO_CATEGORIA[a.categoria]}</td>
                    <td className="texto-quebra">{a.observacao}</td>
                    <td className="acoes-tabela">
                      {!pode ? (
                        <span className="texto-suave texto-pequeno">{a.funcionario_id === perfil.id ? 'Registrada pelo administrador' : ''}</span>
                      ) : cancelando === a.id ? (
                        <div className="confirmar-inline">
                          {pedeMotivo && (
                            <div className="campo">
                              <label htmlFor={`motivo-aus-${a.id}`}>Motivo (mês encerrado)</label>
                              <input id={`motivo-aus-${a.id}`} type="text" maxLength={500} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
                            </div>
                          )}
                          <button type="button" className="botao botao-perigo botao-pequeno" disabled={salvando} onClick={() => void cancelar(a)}>
                            Confirmar cancelamento
                          </button>
                          <button type="button" className="botao botao-pequeno" onClick={() => { setCancelando(null); setMotivo(''); }}>Voltar</button>
                        </div>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="botao botao-pequeno"
                            disabled={inteiraEncerrada}
                            aria-label={`Editar ausência de ${nome}`}
                            onClick={() => { setCancelando(null); setEditando(a); }}
                          >
                            Editar
                          </button>
                          <button
                            type="button"
                            className="botao botao-pequeno"
                            disabled={inicioEncerrado}
                            aria-label={`Cancelar ausência de ${nome}`}
                            onClick={() => { setEditando(null); setMotivo(''); setCancelando(a.id); }}
                          >
                            Cancelar
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
