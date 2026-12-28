import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import CampoData from '../components/CampoData';
import Mensagem, { type MensagemEstado } from '../components/Mensagem';
import { hojeISO } from '../lib/datas';
import {
  AVISO_DADOS_PESSOAIS,
  RASCUNHO_VAZIO,
  ROTULO_ALCANCE,
  ROTULO_AREA,
  ROTULO_PRIORIDADE,
  ROTULO_TIPO_MELHORIA,
  criarMelhoria,
  mensagemErroMelhoria,
  validarNovaMelhoria,
  type ErrosMelhoria,
  type RascunhoMelhoria,
} from '../lib/melhorias';
import type { AlcanceMelhoria, AreaMelhoria, Prioridade, TipoMelhoria } from '../lib/types';

function Erro({ id, texto }: { id: string; texto?: string }) {
  return texto ? <p id={id} className="erro-campo">{texto}</p> : null;
}

/** #/melhorias/nova — formulário com aviso fixo de dados pessoais (M-E1). Grava via criar_melhoria. */
export default function NovaMelhoria() {
  const navigate = useNavigate();
  const hoje = hojeISO();
  const [d, setD] = useState<RascunhoMelhoria>(RASCUNHO_VAZIO);
  const [erros, setErros] = useState<ErrosMelhoria>({});
  const [msg, setMsg] = useState<MensagemEstado | null>(null);
  const [enviando, setEnviando] = useState(false);

  const mudar = (m: Partial<RascunhoMelhoria>) => setD((v) => ({ ...v, ...m }));
  const descr = (campo: keyof RascunhoMelhoria, extra?: string) =>
    [erros[campo] ? `erro-${campo}` : null, extra].filter(Boolean).join(' ') || undefined;

  async function enviar(e: FormEvent) {
    e.preventDefault();
    const v = validarNovaMelhoria(d, hoje);
    setErros(v);
    if (Object.keys(v).length) {
      setMsg({ tipo: 'erro', texto: 'Corrija os campos destacados.' });
      const primeiro = Object.keys(v)[0];
      document.getElementById(`nm-${primeiro}`)?.focus();
      return;
    }
    setEnviando(true);
    setMsg(null);
    try {
      const r = await criarMelhoria(d);
      navigate(`/melhorias/${r.numero}`, { state: { criada: true } });
    } catch (err) {
      setMsg({ tipo: 'erro', texto: mensagemErroMelhoria(err) });
      setEnviando(false);
    }
  }

  return (
    <section className="cartao" aria-labelledby="titulo-nova-melhoria">
      <div className="titulo-com-acao">
        <h2 id="titulo-nova-melhoria">Nova solicitação</h2>
        <Link className="botao" to="/melhorias">Voltar</Link>
      </div>

      <div className="aviso-lgpd" role="note">
        <strong>{AVISO_DADOS_PESSOAIS}</strong> O pedido pode ficar visível a toda a equipe no roteiro. Descreva a situação de forma genérica
        (ex.: "ao incluir uma família com 2 pessoas…").
      </div>

      <form className="form-melhoria" onSubmit={enviar} noValidate>
        <div className="campo">
          <label htmlFor="nm-titulo">Título <span aria-hidden="true">*</span></label>
          <input
            id="nm-titulo"
            type="text"
            maxLength={120}
            value={d.titulo}
            onChange={(e) => mudar({ titulo: e.target.value })}
            aria-invalid={!!erros.titulo}
            aria-describedby={descr('titulo')}
            required
          />
          <Erro id="erro-titulo" texto={erros.titulo} />
        </div>

        <div className="grade grade-2">
          <div className="campo">
            <label htmlFor="nm-tipo">Tipo <span aria-hidden="true">*</span></label>
            <select id="nm-tipo" value={d.tipo} onChange={(e) => mudar({ tipo: e.target.value as TipoMelhoria })} aria-invalid={!!erros.tipo} aria-describedby={descr('tipo')} required>
              <option value="">Escolha…</option>
              {(Object.keys(ROTULO_TIPO_MELHORIA) as TipoMelhoria[]).map((t) => (
                <option key={t} value={t}>{ROTULO_TIPO_MELHORIA[t]}</option>
              ))}
            </select>
            <Erro id="erro-tipo" texto={erros.tipo} />
          </div>
          <div className="campo">
            <label htmlFor="nm-area">Área do sistema <span aria-hidden="true">*</span></label>
            <select id="nm-area" value={d.area} onChange={(e) => mudar({ area: e.target.value as AreaMelhoria })} aria-invalid={!!erros.area} aria-describedby={descr('area')} required>
              <option value="">Escolha…</option>
              {(Object.keys(ROTULO_AREA) as AreaMelhoria[]).map((a) => (
                <option key={a} value={a}>{ROTULO_AREA[a]}</option>
              ))}
            </select>
            <Erro id="erro-area" texto={erros.area} />
          </div>
        </div>

        <div className="campo">
          <label htmlFor="nm-descricao">O que acontece hoje / o que você precisa <span aria-hidden="true">*</span></label>
          <textarea
            id="nm-descricao"
            rows={5}
            maxLength={2000}
            value={d.descricao}
            onChange={(e) => mudar({ descricao: e.target.value })}
            aria-invalid={!!erros.descricao}
            aria-describedby={descr('descricao', 'dica-descricao')}
            required
          />
          <small id="dica-descricao" className="dica">{d.descricao.length}/2000. Passo a passo ajuda: onde clicou, o que esperava, o que apareceu.</small>
          <Erro id="erro-descricao" texto={erros.descricao} />
        </div>

        <div className="campo">
          <label htmlFor="nm-beneficio">Benefício esperado <span aria-hidden="true">*</span></label>
          <textarea
            id="nm-beneficio"
            rows={3}
            maxLength={1000}
            value={d.beneficio}
            onChange={(e) => mudar({ beneficio: e.target.value })}
            aria-invalid={!!erros.beneficio}
            aria-describedby={descr('beneficio')}
            required
          />
          <Erro id="erro-beneficio" texto={erros.beneficio} />
        </div>

        <div className="grade grade-2">
          <div className="campo">
            <label htmlFor="nm-alcance">Quem será beneficiado <span aria-hidden="true">*</span></label>
            <select id="nm-alcance" value={d.alcance} onChange={(e) => mudar({ alcance: e.target.value as AlcanceMelhoria })} aria-invalid={!!erros.alcance} aria-describedby={descr('alcance')} required>
              <option value="">Escolha…</option>
              {(Object.keys(ROTULO_ALCANCE) as AlcanceMelhoria[]).map((a) => (
                <option key={a} value={a}>{ROTULO_ALCANCE[a]}</option>
              ))}
            </select>
            <Erro id="erro-alcance" texto={erros.alcance} />
          </div>
          <div className="campo">
            <label htmlFor="nm-prioridade">Prioridade sugerida <span aria-hidden="true">*</span></label>
            <select id="nm-prioridade" value={d.prioridade} onChange={(e) => mudar({ prioridade: e.target.value as Prioridade })} aria-invalid={!!erros.prioridade} aria-describedby={descr('prioridade')} required>
              {(Object.keys(ROTULO_PRIORIDADE) as Prioridade[]).map((p) => (
                <option key={p} value={p}>{ROTULO_PRIORIDADE[p]}</option>
              ))}
            </select>
            <Erro id="erro-prioridade" texto={erros.prioridade} />
          </div>
        </div>

        {d.prioridade === 'urgente' && (
          <div className="campo">
            <label htmlFor="nm-justificativaUrgencia">Por que é urgente? <span aria-hidden="true">*</span></label>
            <textarea
              id="nm-justificativaUrgencia"
              rows={2}
              maxLength={500}
              value={d.justificativaUrgencia}
              onChange={(e) => mudar({ justificativaUrgencia: e.target.value })}
              aria-invalid={!!erros.justificativaUrgencia}
              aria-describedby={descr('justificativaUrgencia')}
            />
            <Erro id="erro-justificativaUrgencia" texto={erros.justificativaUrgencia} />
          </div>
        )}

        <div className="grade grade-2">
          <CampoData id="nm-prazo" rotulo="Prazo desejado (opcional)" valor={d.prazo ?? ''} min={hoje} onChange={(v) => mudar({ prazo: v || null })} erro={erros.prazo} />
          {d.prazo && (
            <div className="campo">
              <label htmlFor="nm-motivoPrazo">Motivo do prazo (opcional)</label>
              <input
                id="nm-motivoPrazo"
                type="text"
                maxLength={300}
                value={d.motivoPrazo}
                onChange={(e) => mudar({ motivoPrazo: e.target.value })}
                aria-invalid={!!erros.motivoPrazo}
                aria-describedby={descr('motivoPrazo')}
              />
              <Erro id="erro-motivoPrazo" texto={erros.motivoPrazo} />
            </div>
          )}
        </div>

        <Mensagem msg={msg} />
        <div className="acoes">
          <button type="submit" className="botao botao-primario" disabled={enviando}>
            {enviando ? 'Enviando…' : 'Enviar solicitação'}
          </button>
        </div>
      </form>
    </section>
  );
}
