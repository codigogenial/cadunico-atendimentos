import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import Carregando from '../Carregando';
import type { MensagemEstado } from '../Mensagem';
import { formatarData } from '../../lib/datas';
import { ROTULO_ESTADO, listarMelhorias, mensagemErroMelhoria } from '../../lib/melhorias';
import {
  LIMITE_ITENS_MUDANCA,
  SECOES_MUDANCAS,
  listarVersoes,
  publicarVersao,
  rascunhoDaVersao,
  salvarVersao,
  validarVersao,
  type RascunhoVersao,
} from '../../lib/novidades';
import type { Melhoria, Versao } from '../../lib/types';

type Notificar = (m: MensagemEstado) => void;

function Publicar({ v, notificar, onFeito, onCancelar }: { v: Versao; notificar: Notificar; onFeito: () => void; onCancelar: () => void }) {
  const [candidatas, setCandidatas] = useState<Melhoria[] | null>(null);
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set());
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    listarMelhorias({ estados: ['em_testes', 'em_desenvolvimento', 'planejada'] })
      .then((l) => {
        setCandidatas(l);
        setMarcadas(new Set(l.filter((m) => m.estado === 'em_testes').map((m) => m.id)));
      })
      .catch((e) => {
        setCandidatas([]);
        notificar({ tipo: 'erro', texto: mensagemErroMelhoria(e) });
      });
  }, [notificar]);

  function alternar(id: string) {
    setMarcadas((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  async function confirmar() {
    setOcupado(true);
    try {
      await publicarVersao(v.id, [...marcadas]);
      notificar({ tipo: 'sucesso', texto: `Versão ${v.numero} publicada. ${marcadas.size} solicitação(ões) marcada(s) como entregue(s); a equipe verá o aviso de novidades.` });
      onFeito();
    } catch (e) {
      notificar({ tipo: 'erro', texto: mensagemErroMelhoria(e) });
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="form-meta" role="group" aria-labelledby={`t-pub-${v.id}`}>
      <h3 id={`t-pub-${v.id}`}>Publicar versão {v.numero}</h3>
      <p className="texto-pequeno">
        Ao publicar, todos verão o aviso "Novidades da versão {v.numero}". Marque as solicitações entregues nesta versão: elas passam para "Entregue".
        A publicação não pode ser desfeita (o texto continua editável).
      </p>
      {!candidatas ? (
        <Carregando />
      ) : candidatas.length === 0 ? (
        <p className="texto-suave">Nenhuma solicitação planejada, em desenvolvimento ou em testes.</p>
      ) : (
        <fieldset className="lista-checks">
          <legend>Solicitações entregues nesta versão</legend>
          {candidatas.map((m) => (
            <div key={m.id} className="campo-check">
              <input id={`pub-${m.id}`} type="checkbox" checked={marcadas.has(m.id)} onChange={() => alternar(m.id)} />
              <label htmlFor={`pub-${m.id}`}>
                #{m.numero} {m.titulo} <span className="texto-suave">({ROTULO_ESTADO[m.estado]})</span>
              </label>
            </div>
          ))}
        </fieldset>
      )}
      <div className="acoes">
        <button type="button" className="botao botao-primario" disabled={ocupado || !candidatas} onClick={() => void confirmar()}>Confirmar publicação</button>
        <button type="button" className="botao" onClick={onCancelar}>Cancelar</button>
      </div>
    </div>
  );
}

/** Administração → Versões (11.6): editor das notas de versão e publicação (salvar_versao / publicar_versao). */
export default function Versoes({ notificar }: { notificar: Notificar }) {
  const [lista, setLista] = useState<Versao[] | null>(null);
  const [editando, setEditando] = useState<Versao | null | 'nova'>(null);
  const [form, setForm] = useState<RascunhoVersao>(rascunhoDaVersao(null));
  const [erro, setErro] = useState<string | null>(null);
  const [publicando, setPublicando] = useState<Versao | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const carregar = useCallback(() => {
    listarVersoes(false)
      .then(setLista)
      .catch((e) => {
        setLista([]);
        notificar({ tipo: 'erro', texto: mensagemErroMelhoria(e) });
      });
  }, [notificar]);
  useEffect(carregar, [carregar]);

  function abrir(v: Versao | null) {
    setEditando(v ?? 'nova');
    setForm(rascunhoDaVersao(v));
    setErro(null);
    setPublicando(null);
  }

  async function salvar(e: FormEvent) {
    e.preventDefault();
    const msg = validarVersao(form);
    if (msg) return setErro(msg);
    setOcupado(true);
    try {
      await salvarVersao(editando && editando !== 'nova' ? editando.id : null, form);
      notificar({ tipo: 'sucesso', texto: 'Versão salva.' });
      setEditando(null);
      carregar();
    } catch (err) {
      setErro(mensagemErroMelhoria(err));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div>
      <p className="texto-pequeno texto-suave">
        Escreva em linguagem do serviço (o que muda no dia a dia), sem dados pessoais. O texto aparece como texto simples, sem formatação.
      </p>
      <div className="acoes">
        <button type="button" className="botao botao-primario" onClick={() => abrir(null)}>Nova versão</button>
      </div>

      {editando && (
        <form className="form-meta" onSubmit={salvar} aria-labelledby="t-form-versao">
          <h3 id="t-form-versao">{editando === 'nova' ? 'Nova versão' : `Editar versão ${editando.numero}`}</h3>
          <div className="grade grade-2">
            <div className="campo">
              <label htmlFor="v-numero">Número (ex.: v6 ou v6.1)</label>
              <input id="v-numero" type="text" maxLength={12} value={form.numero} onChange={(e) => setForm({ ...form, numero: e.target.value })} />
            </div>
            <div className="campo">
              <label htmlFor="v-titulo">Título</label>
              <input id="v-titulo" type="text" maxLength={120} value={form.titulo} onChange={(e) => setForm({ ...form, titulo: e.target.value })} />
            </div>
          </div>
          <div className="campo">
            <label htmlFor="v-resumo">Resumo</label>
            <textarea id="v-resumo" rows={3} maxLength={2000} value={form.resumo} onChange={(e) => setForm({ ...form, resumo: e.target.value })} />
          </div>
          {SECOES_MUDANCAS.map((s) => (
            <div key={s.chave} className="campo">
              <label htmlFor={`v-${s.chave}`}>{s.titulo} (um item por linha, até {LIMITE_ITENS_MUDANCA})</label>
              <textarea id={`v-${s.chave}`} rows={3} value={form.mudancas[s.chave]} onChange={(e) => setForm({ ...form, mudancas: { ...form.mudancas, [s.chave]: e.target.value } })} />
            </div>
          ))}
          {erro && <p className="erro-campo" role="alert">{erro}</p>}
          <div className="acoes">
            <button type="submit" className="botao botao-primario" disabled={ocupado}>Salvar</button>
            <button type="button" className="botao" onClick={() => setEditando(null)}>Cancelar</button>
          </div>
        </form>
      )}

      {publicando && <Publicar v={publicando} notificar={notificar} onFeito={() => { setPublicando(null); carregar(); }} onCancelar={() => setPublicando(null)} />}

      {!lista ? (
        <Carregando />
      ) : lista.length === 0 ? (
        <p className="texto-suave">Nenhuma versão cadastrada.</p>
      ) : (
        <div className="tabela-rolagem">
          <table className="tabela">
            <thead>
              <tr>
                <th scope="col">Versão</th>
                <th scope="col">Título</th>
                <th scope="col">Situação</th>
                <th scope="col">Ações</th>
              </tr>
            </thead>
            <tbody>
              {lista.map((v) => (
                <tr key={v.id}>
                  <td>{v.numero}</td>
                  <td>{v.titulo}</td>
                  <td>{v.publicada ? `Publicada em ${formatarData(v.publicada_em)}` : 'Rascunho'}</td>
                  <td className="acoes-tabela">
                    <button type="button" className="botao botao-pequeno" onClick={() => abrir(v)}>Editar</button>
                    {!v.publicada && (
                      <button type="button" className="botao botao-pequeno botao-primario" onClick={() => { setPublicando(v); setEditando(null); }}>
                        Publicar
                      </button>
                    )}
                    <Link className="botao botao-pequeno" to={`/novidades/${v.numero}`}>Ver</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
