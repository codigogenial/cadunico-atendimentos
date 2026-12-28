import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import Carregando from '../components/Carregando';
import Mensagem, { type MensagemEstado } from '../components/Mensagem';
import { useAuth } from '../lib/auth';
import { formatarData, formatarDataHora } from '../lib/datas';
import {
  AVISO_DADOS_PESSOAIS,
  ESTADOS_ROTEIRO,
  MSG_DADO_PESSOAL,
  ROTULO_ALCANCE,
  ROTULO_AREA,
  ROTULO_ESTADO,
  ROTULO_PRIORIDADE,
  ROTULO_TIPO_MELHORIA,
  TRANSICOES,
  buscarMelhoriaPorId,
  buscarMelhoriaPorNumero,
  comentarMelhoria,
  editarComentario,
  exigenciasTransicao,
  listarEventos,
  marcarMelhoriaLida,
  mensagemErroMelhoria,
  mudarEstado,
  ocultarComentario,
  pareceDadoPessoal,
  podeEditarComentario,
  podeComentarMelhoria,
  podeReabrir,
  redigirMelhoria,
  triarMelhoria,
  validarTransicao,
  type DadosTransicao,
} from '../lib/melhorias';
import type { EstadoMelhoria, EventoMelhoria, Melhoria, Prioridade } from '../lib/types';
import { SeloEstado } from './Melhorias';

export const TEXTO_OCULTO = 'Oculto pelo administrador (dado pessoal)';
export const AVISO_PLANEJAR =
  'Ao planejar, esta solicitação entra no roteiro: a linha do tempo (comentários) e o nome do solicitante ficam visíveis a toda a equipe. ' +
  'Se houver dado pessoal no texto ou nos comentários, use "Editar texto (remover dado pessoal)" ou "Ocultar" antes de continuar.';

/** Texto livre sempre como texto puro (React escapa; quebras de linha preservadas pelo CSS). */
function TextoPuro({ texto, className = 'texto-livre' }: { texto: string | null; className?: string }) {
  if (!texto) return null;
  return <p className={className}>{texto}</p>;
}

function descricaoEvento(e: EventoMelhoria): string {
  switch (e.tipo) {
    case 'criacao':
      return `${e.autor_nome} enviou a solicitação`;
    case 'estado':
      return `${e.autor_nome} mudou o estado${e.estado_de ? ` de "${ROTULO_ESTADO[e.estado_de]}"` : ''} para "${e.estado_para ? ROTULO_ESTADO[e.estado_para] : '—'}"`;
    case 'comentario':
      return `${e.autor_nome} comentou`;
    case 'triagem':
      return `${e.autor_nome} fez a triagem`;
    case 'redacao':
      return `${e.autor_nome} editou o texto da solicitação para remover dado pessoal`;
    case 'validacao':
      return `${e.autor_nome} registrou uma validação`;
    default:
      return e.autor_nome;
  }
}

interface ItemProps {
  e: EventoMelhoria;
  uid: string;
  admin: boolean;
  onAlterado: () => void;
}

function ItemLinhaDoTempo({ e, uid, admin, onAlterado }: ItemProps) {
  const [editando, setEditando] = useState(false);
  const [texto, setTexto] = useState(e.texto ?? '');
  const [ocultando, setOcultando] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [msg, setMsg] = useState<MensagemEstado | null>(null);
  const [salvando, setSalvando] = useState(false);
  const editavel = podeEditarComentario(e, uid);

  async function salvarEdicao() {
    if (!texto.trim()) return setMsg({ tipo: 'erro', texto: 'O comentário não pode ficar vazio.' });
    if (pareceDadoPessoal(texto)) return setMsg({ tipo: 'erro', texto: MSG_DADO_PESSOAL });
    setSalvando(true);
    try {
      await editarComentario(e.id, texto);
      setEditando(false);
      onAlterado();
    } catch (err) {
      setMsg({ tipo: 'erro', texto: mensagemErroMelhoria(err) });
    } finally {
      setSalvando(false);
    }
  }

  async function confirmarOcultar() {
    const m = motivo.trim();
    if (m.length < 5 || m.length > 300) return setMsg({ tipo: 'erro', texto: 'Informe o motivo (5 a 300 caracteres).' });
    setSalvando(true);
    try {
      await ocultarComentario(e.id, m);
      setOcultando(false);
      onAlterado();
    } catch (err) {
      setMsg({ tipo: 'erro', texto: mensagemErroMelhoria(err) });
    } finally {
      setSalvando(false);
    }
  }

  return (
    <li className={`evento evento-${e.tipo}`}>
      <p className="evento-cabecalho">
        <strong>{descricaoEvento(e)}</strong>{' '}
        <span className="texto-suave texto-pequeno">
          em {formatarDataHora(e.created_at)}
          {e.editado_em ? ' (editado)' : ''}
        </span>
      </p>
      {e.oculto ? (
        <p className="evento-oculto texto-suave">{TEXTO_OCULTO}</p>
      ) : editando ? (
        <div className="campo">
          <label htmlFor={`ed-${e.id}`}>Corrigir comentário</label>
          <textarea id={`ed-${e.id}`} rows={3} maxLength={2000} value={texto} onChange={(ev) => setTexto(ev.target.value)} />
          <div className="acoes">
            <button type="button" className="botao botao-pequeno botao-primario" disabled={salvando} onClick={() => void salvarEdicao()}>Salvar correção</button>
            <button type="button" className="botao botao-pequeno" onClick={() => { setEditando(false); setTexto(e.texto ?? ''); }}>Cancelar</button>
          </div>
        </div>
      ) : (
        <TextoPuro texto={e.tipo === 'redacao' && e.texto ? `Motivo: ${e.texto}` : e.texto} />
      )}
      {!e.oculto && !editando && (editavel || (admin && e.tipo === 'comentario')) && (
        <div className="acoes acoes-evento">
          {editavel && (
            <button type="button" className="botao botao-pequeno" onClick={() => setEditando(true)}>Corrigir (até 15 min)</button>
          )}
          {admin && e.tipo === 'comentario' && !ocultando && (
            <button type="button" className="botao botao-pequeno" onClick={() => setOcultando(true)}>Ocultar (dado pessoal)</button>
          )}
        </div>
      )}
      {ocultando && (
        <div className="confirmar-inline">
          <label htmlFor={`oc-${e.id}`}>Motivo para ocultar (o texto será descartado)</label>
          <input id={`oc-${e.id}`} type="text" maxLength={300} value={motivo} onChange={(ev) => setMotivo(ev.target.value)} />
          <div className="acoes">
            <button type="button" className="botao botao-pequeno botao-perigo" disabled={salvando} onClick={() => void confirmarOcultar()}>Confirmar ocultação</button>
            <button type="button" className="botao botao-pequeno" onClick={() => setOcultando(false)}>Cancelar</button>
          </div>
        </div>
      )}
      <Mensagem msg={msg} />
    </li>
  );
}

const TRANSICAO_VAZIA: DadosTransicao = { comentario: '', previsao: '', prioridade: '', comoTestar: '', duplicadaDe: '' };

function PainelEstado({ m, onAlterado }: { m: Melhoria; onAlterado: (texto: string) => void }) {
  const opcoes = TRANSICOES[m.estado];
  const [para, setPara] = useState<EstadoMelhoria | ''>('');
  const [d, setD] = useState<DadosTransicao>(TRANSICAO_VAZIA);
  const [revisado, setRevisado] = useState(false);
  const [msg, setMsg] = useState<MensagemEstado | null>(null);
  const [salvando, setSalvando] = useState(false);
  const ex = para ? exigenciasTransicao(para) : null;
  const entraNoRoteiro = !!para && ESTADOS_ROTEIRO.includes(para) && !ESTADOS_ROTEIRO.includes(m.estado);

  async function aplicar(ev: FormEvent) {
    ev.preventDefault();
    if (!para) return setMsg({ tipo: 'erro', texto: 'Escolha o novo estado.' });
    const erro = validarTransicao(m, para, d);
    if (erro) return setMsg({ tipo: 'erro', texto: erro });
    if (entraNoRoteiro && !revisado) return setMsg({ tipo: 'erro', texto: 'Confirme que revisou o texto e os comentários antes de planejar.' });
    setSalvando(true);
    setMsg(null);
    try {
      let duplicadaDe = '';
      if (para === 'duplicada') {
        const n = Number(d.duplicadaDe.replace('#', '').trim());
        const original = Number.isInteger(n) && n > 0 ? await buscarMelhoriaPorNumero(n) : null;
        if (!original || original.id === m.id) {
          setSalvando(false);
          return setMsg({ tipo: 'erro', texto: 'Informe a solicitação original.' });
        }
        duplicadaDe = original.id;
      }
      await mudarEstado(m.id, para, { ...d, duplicadaDe });
      setPara('');
      setD(TRANSICAO_VAZIA);
      setRevisado(false);
      onAlterado(`Estado alterado para "${ROTULO_ESTADO[para]}".`);
    } catch (err) {
      setMsg({ tipo: 'erro', texto: mensagemErroMelhoria(err) });
    } finally {
      setSalvando(false);
    }
  }

  return (
    <form className="painel-admin" onSubmit={aplicar} aria-labelledby="t-estado">
      <h3 id="t-estado">Mudar estado</h3>
      {m.estado === 'em_testes' && (
        <p className="texto-pequeno texto-suave">Para marcar como entregue, publique uma versão com esta solicitação em Administração → Versões.</p>
      )}
      <div className="campo">
        <label htmlFor="me-para">Novo estado</label>
        <select id="me-para" value={para} onChange={(e) => { setPara(e.target.value as EstadoMelhoria | ''); setMsg(null); }}>
          <option value="">Escolha…</option>
          {opcoes.map((o) => (
            <option key={o} value={o}>{ROTULO_ESTADO[o]}</option>
          ))}
        </select>
      </div>
      {ex && (
        <>
          {entraNoRoteiro && (
            <div className="aviso-lgpd" role="note">
              <p>{AVISO_PLANEJAR}</p>
              <div className="campo-check">
                <input id="me-revisado" type="checkbox" checked={revisado} onChange={(e) => setRevisado(e.target.checked)} />
                <label htmlFor="me-revisado">Revisei o texto e os comentários: não há dado pessoal.</label>
              </div>
            </div>
          )}
          {(ex.previsao || ex.prioridade) && (
            <div className="grade grade-2">
              <div className="campo">
                <label htmlFor="me-previsao">Versão ou mês previsto</label>
                <input id="me-previsao" type="text" maxLength={40} placeholder={m.previsao ?? 'Ex.: v6 – fev/2027'} value={d.previsao} onChange={(e) => setD({ ...d, previsao: e.target.value })} />
              </div>
              <div className="campo">
                <label htmlFor="me-prioridade">Prioridade final</label>
                <select id="me-prioridade" value={d.prioridade || m.prioridade_final || ''} onChange={(e) => setD({ ...d, prioridade: e.target.value as Prioridade | '' })}>
                  <option value="">Escolha…</option>
                  {(Object.keys(ROTULO_PRIORIDADE) as Prioridade[]).map((p) => (
                    <option key={p} value={p}>{ROTULO_PRIORIDADE[p]}</option>
                  ))}
                </select>
              </div>
            </div>
          )}
          {ex.comoTestar && (
            <div className="campo">
              <label htmlFor="me-testar">Como testar</label>
              <textarea id="me-testar" rows={3} maxLength={2000} placeholder={m.como_testar ?? ''} value={d.comoTestar} onChange={(e) => setD({ ...d, comoTestar: e.target.value })} />
            </div>
          )}
          {ex.duplicadaDe && (
            <div className="campo">
              <label htmlFor="me-dup">Número da solicitação original</label>
              <input id="me-dup" type="text" inputMode="numeric" placeholder="Ex.: 12" value={d.duplicadaDe} onChange={(e) => setD({ ...d, duplicadaDe: e.target.value })} />
            </div>
          )}
          <div className="campo">
            <label htmlFor="me-comentario">{ex.rotuloComentario}</label>
            <textarea id="me-comentario" rows={3} maxLength={2000} value={d.comentario} onChange={(e) => setD({ ...d, comentario: e.target.value })} />
            <small className="dica">{AVISO_DADOS_PESSOAIS}</small>
          </div>
        </>
      )}
      <Mensagem msg={msg} />
      <button type="submit" className="botao botao-primario" disabled={salvando || !para}>Aplicar</button>
    </form>
  );
}

function PainelTriagem({ m, onAlterado }: { m: Melhoria; onAlterado: (texto: string) => void }) {
  const [prioridade, setPrioridade] = useState<Prioridade | ''>(m.prioridade_final ?? '');
  const [previsao, setPrevisao] = useState(m.previsao ?? '');
  const [ordem, setOrdem] = useState(String(m.ordem ?? 0));
  const [msg, setMsg] = useState<MensagemEstado | null>(null);
  const [salvando, setSalvando] = useState(false);

  async function salvar(ev: FormEvent) {
    ev.preventDefault();
    const o = Number(ordem);
    if (!Number.isInteger(o)) return setMsg({ tipo: 'erro', texto: 'A ordem deve ser um número inteiro.' });
    if (previsao.trim().length > 40) return setMsg({ tipo: 'erro', texto: 'A previsão deve ter no máximo 40 caracteres.' });
    setSalvando(true);
    try {
      await triarMelhoria(m.id, prioridade || null, previsao.trim() === (m.previsao ?? '') ? null : previsao.trim(), o);
      onAlterado('Triagem salva.');
    } catch (err) {
      setMsg({ tipo: 'erro', texto: mensagemErroMelhoria(err) });
    } finally {
      setSalvando(false);
    }
  }

  return (
    <form className="painel-admin" onSubmit={salvar} aria-labelledby="t-triagem">
      <h3 id="t-triagem">Triagem</h3>
      <div className="grade grade-3">
        <div className="campo">
          <label htmlFor="tr-prio">Prioridade final</label>
          <select id="tr-prio" value={prioridade} onChange={(e) => setPrioridade(e.target.value as Prioridade | '')}>
            <option value="">Não definida</option>
            {(Object.keys(ROTULO_PRIORIDADE) as Prioridade[]).map((p) => (
              <option key={p} value={p}>{ROTULO_PRIORIDADE[p]}</option>
            ))}
          </select>
        </div>
        <div className="campo">
          <label htmlFor="tr-prev">Previsão</label>
          <input id="tr-prev" type="text" maxLength={40} value={previsao} onChange={(e) => setPrevisao(e.target.value)} />
        </div>
        <div className="campo">
          <label htmlFor="tr-ordem">Ordem no roteiro</label>
          <input id="tr-ordem" type="number" step={1} value={ordem} onChange={(e) => setOrdem(e.target.value)} />
        </div>
      </div>
      <Mensagem msg={msg} />
      <button type="submit" className="botao" disabled={salvando}>Salvar triagem</button>
    </form>
  );
}

function PainelRedacao({ m, onAlterado }: { m: Melhoria; onAlterado: (texto: string) => void }) {
  const [aberto, setAberto] = useState(false);
  const [titulo, setTitulo] = useState(m.titulo);
  const [descricao, setDescricao] = useState(m.descricao);
  const [beneficio, setBeneficio] = useState(m.beneficio);
  const [justificativa, setJustificativa] = useState(m.justificativa_urgencia ?? '');
  const [motivoPrazo, setMotivoPrazo] = useState(m.motivo_prazo ?? '');
  const [motivo, setMotivo] = useState('');
  const [msg, setMsg] = useState<MensagemEstado | null>(null);
  const [salvando, setSalvando] = useState(false);

  if (!aberto) {
    return (
      <div className="painel-admin">
        <h3>Remover dado pessoal</h3>
        <p className="texto-pequeno texto-suave">Edite o texto do solicitante se ele escreveu nome, NIS, CPF ou endereço. O texto antigo não é guardado.</p>
        <button type="button" className="botao" onClick={() => setAberto(true)}>Editar texto (remover dado pessoal)</button>
      </div>
    );
  }

  async function salvar(ev: FormEvent) {
    ev.preventDefault();
    const mot = motivo.trim();
    if (mot.length < 5 || mot.length > 300) return setMsg({ tipo: 'erro', texto: 'Informe o motivo (5 a 300 caracteres).' });
    const j = justificativa.trim();
    if (m.justificativa_urgencia && j && (j.length < 10 || j.length > 500))
      return setMsg({ tipo: 'erro', texto: 'A justificativa da urgência deve ter de 10 a 500 caracteres (ou fique em branco para apagar).' });
    setSalvando(true);
    try {
      await redigirMelhoria(m.id, {
        titulo,
        descricao,
        beneficio,
        motivo: mot,
        // null mantém; '' apaga; texto substitui (revisão de segurança).
        justificativaUrgencia: j === (m.justificativa_urgencia ?? '') ? null : j,
        motivoPrazo: motivoPrazo.trim() === (m.motivo_prazo ?? '') ? null : motivoPrazo.trim(),
      });
      setAberto(false);
      setMotivo('');
      onAlterado('Texto da solicitação atualizado.');
    } catch (err) {
      setMsg({ tipo: 'erro', texto: mensagemErroMelhoria(err) });
    } finally {
      setSalvando(false);
    }
  }

  return (
    <form className="painel-admin" onSubmit={salvar} aria-labelledby="t-redacao">
      <h3 id="t-redacao">Remover dado pessoal</h3>
      <div className="campo">
        <label htmlFor="rd-titulo">Título</label>
        <input id="rd-titulo" type="text" maxLength={120} value={titulo} onChange={(e) => setTitulo(e.target.value)} />
      </div>
      <div className="campo">
        <label htmlFor="rd-desc">Descrição</label>
        <textarea id="rd-desc" rows={5} maxLength={2000} value={descricao} onChange={(e) => setDescricao(e.target.value)} />
      </div>
      <div className="campo">
        <label htmlFor="rd-ben">Benefício esperado</label>
        <textarea id="rd-ben" rows={3} maxLength={1000} value={beneficio} onChange={(e) => setBeneficio(e.target.value)} />
      </div>
      {m.justificativa_urgencia !== null && (
        <div className="campo">
          <label htmlFor="rd-just">Justificativa da urgência (em branco apaga)</label>
          <textarea id="rd-just" rows={2} maxLength={500} value={justificativa} onChange={(e) => setJustificativa(e.target.value)} />
        </div>
      )}
      {m.motivo_prazo !== null && (
        <div className="campo">
          <label htmlFor="rd-mprazo">Motivo do prazo (em branco apaga)</label>
          <input id="rd-mprazo" type="text" maxLength={300} value={motivoPrazo} onChange={(e) => setMotivoPrazo(e.target.value)} />
        </div>
      )}
      <div className="campo">
        <label htmlFor="rd-motivo">Motivo da edição (fica na linha do tempo)</label>
        <input id="rd-motivo" type="text" maxLength={300} value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ex.: removido NIS de família" />
      </div>
      <Mensagem msg={msg} />
      <div className="acoes">
        <button type="submit" className="botao botao-primario" disabled={salvando}>Salvar texto</button>
        <button type="button" className="botao" onClick={() => setAberto(false)}>Cancelar</button>
      </div>
    </form>
  );
}

/** #/melhorias/:numero — detalhe, linha do tempo e ações conforme papel/estado. Chama marcar_melhoria_lida ao abrir. */
export default function MelhoriaDetalhe() {
  const { numero } = useParams();
  const { perfil } = useAuth();
  const location = useLocation();
  const admin = perfil?.papel === 'admin';
  const [m, setM] = useState<Melhoria | null | undefined>(undefined);
  const [eventos, setEventos] = useState<EventoMelhoria[]>([]);
  const [original, setOriginal] = useState<{ numero: number; titulo: string } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [msg, setMsg] = useState<MensagemEstado | null>(
    (location.state as { criada?: boolean } | null)?.criada ? { tipo: 'sucesso', texto: `Solicitação #${numero} enviada. Você será avisado no menu quando houver resposta.` } : null,
  );
  const [comentario, setComentario] = useState('');
  const [reabrir, setReabrir] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const marcada = useRef<string | null>(null);

  const carregar = useCallback(async () => {
    const n = Number(numero);
    if (!Number.isInteger(n) || n <= 0) {
      setM(null);
      return;
    }
    try {
      const item = await buscarMelhoriaPorNumero(n);
      setM(item);
      if (!item) return;
      const [ev, orig] = await Promise.all([
        listarEventos(item.id),
        item.duplicada_de ? buscarMelhoriaPorId(item.duplicada_de).catch(() => null) : Promise.resolve(null),
      ]);
      setEventos(ev);
      setOriginal(orig);
      if (marcada.current !== item.id) {
        marcada.current = item.id;
        marcarMelhoriaLida(item.id).catch(() => undefined);
      }
    } catch (e) {
      setErro(`Não foi possível carregar a solicitação. ${mensagemErroMelhoria(e)}`);
      setM((v) => (v === undefined ? null : v));
    }
  }, [numero]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  if (!perfil) return null;
  if (m === undefined && !erro) return <Carregando texto="Carregando solicitação…" />;
  if (!m) {
    return (
      <section className="cartao">
        <h2>Solicitação não encontrada</h2>
        {erro ? <Mensagem msg={{ tipo: 'erro', texto: erro }} /> : <p>A solicitação não existe ou você não tem acesso a ela.</p>}
        <Link className="botao" to="/melhorias">Voltar para Melhorias</Link>
      </section>
    );
  }

  const podeComentar = podeComentarMelhoria(m, perfil);
  const reabrivel = podeReabrir(m, perfil.id);

  const aoAlterar = (texto: string) => {
    setMsg({ tipo: 'sucesso', texto });
    void carregar();
  };

  async function enviarComentario(ev: FormEvent) {
    ev.preventDefault();
    if (!m) return;
    const t = comentario.trim();
    if (!t) return setMsg({ tipo: 'erro', texto: reabrir ? 'Explique por que a entrega não atendeu.' : 'Escreva o comentário.' });
    if (pareceDadoPessoal(t)) return setMsg({ tipo: 'erro', texto: MSG_DADO_PESSOAL });
    setEnviando(true);
    try {
      if (reabrir) {
        await mudarEstado(m.id, 'em_analise', { comentario: t });
        setReabrir(false);
        aoAlterar('Solicitação reaberta para análise.');
      } else {
        await comentarMelhoria(m.id, t);
        aoAlterar('Comentário enviado.');
      }
      setComentario('');
    } catch (err) {
      setMsg({ tipo: 'erro', texto: mensagemErroMelhoria(err) });
    } finally {
      setEnviando(false);
    }
  }

  return (
    <article className="cartao melhoria-detalhe" aria-labelledby="titulo-melhoria">
      <div className="titulo-com-acao">
        <h2 id="titulo-melhoria">
          <span className="melhoria-numero">#{m.numero}</span> {m.titulo}
        </h2>
        <Link className="botao" to="/melhorias">Voltar</Link>
      </div>
      <p>
        <SeloEstado estado={m.estado} />
      </p>
      <Mensagem msg={msg} onFechar={() => setMsg(null)} />

      <dl className="melhoria-dados">
        <div><dt>Tipo</dt><dd>{ROTULO_TIPO_MELHORIA[m.tipo]}</dd></div>
        <div><dt>Área</dt><dd>{ROTULO_AREA[m.area]}</dd></div>
        <div><dt>Quem será beneficiado</dt><dd>{ROTULO_ALCANCE[m.alcance]}</dd></div>
        <div><dt>Prioridade sugerida</dt><dd>{ROTULO_PRIORIDADE[m.prioridade_sugerida]}</dd></div>
        {m.prioridade_final && <div><dt>Prioridade final</dt><dd>{ROTULO_PRIORIDADE[m.prioridade_final]}</dd></div>}
        {m.previsao && <div><dt>Previsão</dt><dd>{m.previsao}</dd></div>}
        {m.prazo_desejado && <div><dt>Prazo desejado</dt><dd>{formatarData(m.prazo_desejado)}</dd></div>}
        <div><dt>Enviada por</dt><dd>{m.solicitante_nome} em {formatarData(m.created_at)}</dd></div>
        {m.entregue_em && <div><dt>Entregue em</dt><dd>{formatarData(m.entregue_em)}</dd></div>}
        {m.estado === 'duplicada' && original && (
          <div><dt>Duplicada de</dt><dd><Link to={`/melhorias/${original.numero}`}>#{original.numero} {original.titulo}</Link></dd></div>
        )}
      </dl>

      <h3>Descrição</h3>
      <TextoPuro texto={m.descricao} />
      <h3>Benefício esperado</h3>
      <TextoPuro texto={m.beneficio} />
      {m.justificativa_urgencia && (
        <>
          <h3>Por que é urgente</h3>
          <TextoPuro texto={m.justificativa_urgencia} />
        </>
      )}
      {m.motivo_prazo && (
        <>
          <h3>Motivo do prazo</h3>
          <TextoPuro texto={m.motivo_prazo} />
        </>
      )}
      {m.como_testar && (m.estado === 'em_testes' || m.estado === 'entregue') && (
        <>
          <h3>Como testar</h3>
          <TextoPuro texto={m.como_testar} />
        </>
      )}

      <section aria-labelledby="t-linha" className="linha-do-tempo">
        <h3 id="t-linha">Linha do tempo</h3>
        <ol className="eventos">
          {eventos.map((e) => (
            <ItemLinhaDoTempo key={e.id} e={e} uid={perfil.id} admin={admin} onAlterado={() => void carregar()} />
          ))}
        </ol>
      </section>

      {(podeComentar || reabrivel) && (
        <form className="form-comentario" onSubmit={enviarComentario} aria-label={reabrir ? 'Reabrir entrega' : 'Comentar'}>
          {reabrivel && (
            <div className="campo-check">
              <input id="mc-reabrir" type="checkbox" checked={reabrir} onChange={(e) => setReabrir(e.target.checked)} />
              <label htmlFor="mc-reabrir">A entrega não atendeu: reabrir para análise (até 30 dias após a entrega)</label>
            </div>
          )}
          <div className="campo">
            <label htmlFor="mc-texto">{reabrir ? 'Explique o que não atendeu' : 'Comentário'}</label>
            <textarea id="mc-texto" rows={3} maxLength={2000} value={comentario} onChange={(e) => setComentario(e.target.value)} aria-describedby="mc-aviso" />
            <small id="mc-aviso" className="dica">{AVISO_DADOS_PESSOAIS} Você pode corrigir o comentário por 15 minutos.</small>
          </div>
          <button type="submit" className="botao botao-primario" disabled={enviando || (!podeComentar && !reabrir)}>
            {reabrir ? 'Reabrir solicitação' : 'Enviar comentário'}
          </button>
        </form>
      )}

      {admin && (
        <div className="paineis-admin">
          {TRANSICOES[m.estado].length > 0 && <PainelEstado key={`e-${m.estado}`} m={m} onAlterado={aoAlterar} />}
          <PainelTriagem key={`t-${m.updated_at}`} m={m} onAlterado={aoAlterar} />
          <PainelRedacao key={`r-${m.updated_at}`} m={m} onAlterado={aoAlterar} />
        </div>
      )}
    </article>
  );
}
