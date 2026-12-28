import { useCallback, useEffect, useState, type FormEvent } from 'react';
import CampoData from '../CampoData';
import Carregando from '../Carregando';
import type { MensagemEstado } from '../Mensagem';
import { listarCras } from '../../lib/dados';
import { copiarFeriadosAno, desativarFeriado, listarFeriados, mensagemErroGestao, salvarFeriado, type DadosFeriado } from '../../lib/dadosGestao';
import { hojeISO, isoParaBR } from '../../lib/datas';
import { NOME_DIA, feriadosNacionais, periodoEncerrado } from '../../lib/gestao';
import type { AbrangenciaFeriado, Cras, Feriado } from '../../lib/types';

type Notificar = (m: MensagemEstado) => void;

export const ROTULO_ABRANGENCIA: Record<AbrangenciaFeriado, string> = {
  nacional: 'Nacional',
  estadual: 'Estadual',
  municipal: 'Municipal',
  ponto_facultativo: 'Ponto facultativo',
};

const VAZIO: DadosFeriado = { data: '', descricao: '', abrangencia: 'municipal', cras_id: null, meio_periodo: false, recorrente: false };

export function validarFeriado(d: DadosFeriado, pedeMotivo: boolean, motivo: string): string | null {
  if (!d.data) return 'Informe a data (dd/mm/aaaa).';
  const desc = d.descricao.trim();
  if (desc.length < 3 || desc.length > 120) return 'A descrição deve ter de 3 a 120 caracteres.';
  if (pedeMotivo) {
    const m = motivo.trim();
    if (m.length < 10 || m.length > 500) return 'Período encerrado: informe o motivo da alteração (10 a 500 caracteres).';
  }
  return null;
}

function diaSemana(iso: string): string {
  const d = new Date(`${iso}T12:00:00`);
  return NOME_DIA[d.getDay()] ?? '';
}

/** Administração → Feriados (G-E2): calendário anual usado nas metas, ausências e alertas. Só admin grava (RPC). */
export default function Feriados({ notificar }: { notificar: Notificar }) {
  const hoje = hojeISO();
  const anoAtual = Number(hoje.slice(0, 4));
  const [ano, setAno] = useState(anoAtual);
  const [lista, setLista] = useState<Feriado[] | null>(null);
  const [cras, setCras] = useState<Cras[]>([]);
  const [editando, setEditando] = useState<Feriado | null>(null);
  const [form, setForm] = useState<DadosFeriado | null>(null);
  const [motivo, setMotivo] = useState('');
  const [erroForm, setErroForm] = useState<string | null>(null);
  const [desativando, setDesativando] = useState<Feriado | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const carregar = useCallback(() => {
    setLista(null);
    listarFeriados(`${ano}-01-01`, `${ano}-12-31`)
      .then(setLista)
      .catch((e) => {
        setLista([]);
        notificar({ tipo: 'erro', texto: mensagemErroGestao(e) });
      });
  }, [ano, notificar]);
  useEffect(carregar, [carregar]);
  useEffect(() => {
    listarCras(true).then(setCras).catch(() => setCras([]));
  }, []);

  const pedeMotivoForm = !!form?.data && periodoEncerrado('feriado', form.data, hoje);
  const pedeMotivoDesativar = !!desativando && periodoEncerrado('feriado', desativando.data, hoje);

  function abrir(f: Feriado | null) {
    setEditando(f);
    setForm(f ? { data: f.data, descricao: f.descricao, abrangencia: f.abrangencia, cras_id: f.cras_id, meio_periodo: f.meio_periodo, recorrente: f.recorrente } : { ...VAZIO });
    setMotivo('');
    setErroForm(null);
    setDesativando(null);
  }

  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (!form) return;
    const d = { ...form, cras_id: form.abrangencia === 'ponto_facultativo' ? form.cras_id : null };
    const erro = validarFeriado(d, pedeMotivoForm, motivo);
    if (erro) return setErroForm(erro);
    setOcupado(true);
    try {
      await salvarFeriado(editando?.id ?? null, { ...d, descricao: d.descricao.trim() }, pedeMotivoForm ? motivo.trim() : null);
      notificar({ tipo: 'sucesso', texto: editando ? 'Feriado atualizado. As metas foram recalculadas.' : 'Feriado cadastrado. As metas foram recalculadas.' });
      setForm(null);
      setEditando(null);
      if (d.data.slice(0, 4) !== String(ano)) setAno(Number(d.data.slice(0, 4)));
      else carregar();
    } catch (err) {
      setErroForm(mensagemErroGestao(err));
    } finally {
      setOcupado(false);
    }
  }

  async function confirmarDesativar() {
    if (!desativando) return;
    const m = motivo.trim();
    if (pedeMotivoDesativar && (m.length < 10 || m.length > 500)) {
      return notificar({ tipo: 'erro', texto: 'Período encerrado: informe o motivo (10 a 500 caracteres).' });
    }
    setOcupado(true);
    try {
      await desativarFeriado(desativando.id, pedeMotivoDesativar ? m : null);
      notificar({ tipo: 'sucesso', texto: 'Feriado removido do calendário. Ele continua no histórico.' });
      setDesativando(null);
      setMotivo('');
      carregar();
    } catch (err) {
      notificar({ tipo: 'erro', texto: mensagemErroGestao(err) });
    } finally {
      setOcupado(false);
    }
  }

  async function copiarAnterior() {
    setOcupado(true);
    try {
      const n = await copiarFeriadosAno(ano - 1, ano);
      notificar({ tipo: n > 0 ? 'sucesso' : 'info', texto: n > 0 ? `${n} feriado(s) recorrente(s) copiado(s) de ${ano - 1}.` : `Nenhum feriado recorrente novo para copiar de ${ano - 1}.` });
      carregar();
    } catch (err) {
      notificar({ tipo: 'erro', texto: mensagemErroGestao(err) });
    } finally {
      setOcupado(false);
    }
  }

  async function preencherNacionais() {
    const existentes = new Set((lista ?? []).filter((f) => f.cras_id === null).map((f) => f.data));
    const novos = feriadosNacionais(ano).filter((f) => !existentes.has(f.data) && !periodoEncerrado('feriado', f.data, hoje));
    if (novos.length === 0) return notificar({ tipo: 'info', texto: `Os feriados nacionais de ${ano} já estão cadastrados (ou o período já foi encerrado).` });
    setOcupado(true);
    let ok = 0;
    try {
      for (const f of novos) {
        await salvarFeriado(null, { data: f.data, descricao: f.descricao, abrangencia: 'nacional', cras_id: null, meio_periodo: false, recorrente: f.recorrente });
        ok++;
      }
      notificar({ tipo: 'sucesso', texto: `${ok} feriado(s) nacional(is) cadastrado(s) em ${ano}.` });
    } catch (err) {
      notificar({ tipo: 'erro', texto: `${ok} cadastrado(s); depois houve erro: ${mensagemErroGestao(err)}` });
    } finally {
      setOcupado(false);
      carregar();
    }
  }

  const nomeCras = (id: string | null) => (id ? cras.find((c) => c.id === id)?.nome ?? 'CRAS' : 'Todos');

  return (
    <div>
      <p className="texto-pequeno texto-suave">
        Feriados e pontos facultativos são descontados dos dias úteis em todas as metas, no "Minha meta", nos alertas e no Relatório Mensal.
        Meses encerrados (após o dia 5 do mês seguinte) exigem motivo.
      </p>
      <div className="form-linha">
        <div className="campo">
          <label htmlFor="fer-ano">Ano</label>
          <select id="fer-ano" value={ano} onChange={(e) => setAno(Number(e.target.value))}>
            {[anoAtual - 2, anoAtual - 1, anoAtual, anoAtual + 1].map((a) => (
              <option key={a} value={a}>{a}</option>
            ))}
          </select>
        </div>
        <button type="button" className="botao botao-primario" onClick={() => abrir(null)} disabled={ocupado}>Novo feriado</button>
        <button type="button" className="botao" onClick={() => void copiarAnterior()} disabled={ocupado}>Copiar recorrentes de {ano - 1}</button>
        <button type="button" className="botao" onClick={() => void preencherNacionais()} disabled={ocupado || !lista}>Preencher feriados nacionais de {ano}</button>
      </div>

      {form && (
        <form className="form-meta" onSubmit={salvar} aria-labelledby="t-form-feriado">
          <h3 id="t-form-feriado">{editando ? 'Editar feriado' : 'Novo feriado'}</h3>
          <div className="grade grade-2">
            <CampoData id="fer-data" rotulo="Data" valor={form.data} onChange={(v) => setForm({ ...form, data: v })} obrigatorio />
            <div className="campo">
              <label htmlFor="fer-desc">Descrição</label>
              <input id="fer-desc" type="text" maxLength={120} value={form.descricao} onChange={(e) => setForm({ ...form, descricao: e.target.value })} />
            </div>
            <div className="campo">
              <label htmlFor="fer-abr">Abrangência</label>
              <select id="fer-abr" value={form.abrangencia} onChange={(e) => setForm({ ...form, abrangencia: e.target.value as AbrangenciaFeriado })}>
                {(Object.keys(ROTULO_ABRANGENCIA) as AbrangenciaFeriado[]).map((a) => (
                  <option key={a} value={a}>{ROTULO_ABRANGENCIA[a]}</option>
                ))}
              </select>
            </div>
            {form.abrangencia === 'ponto_facultativo' && (
              <div className="campo">
                <label htmlFor="fer-cras">Vale para</label>
                <select id="fer-cras" value={form.cras_id ?? ''} onChange={(e) => setForm({ ...form, cras_id: e.target.value || null })}>
                  <option value="">Todos os CRAS</option>
                  {cras.filter((c) => c.ativo).map((c) => (
                    <option key={c.id} value={c.id}>{c.nome}</option>
                  ))}
                </select>
              </div>
            )}
          </div>
          <div className="campo-check">
            <input id="fer-meio" type="checkbox" checked={form.meio_periodo} onChange={(e) => setForm({ ...form, meio_periodo: e.target.checked })} />
            <label htmlFor="fer-meio">Meio período (conta meio dia)</label>
          </div>
          <div className="campo-check">
            <input id="fer-rec" type="checkbox" checked={form.recorrente} onChange={(e) => setForm({ ...form, recorrente: e.target.checked })} />
            <label htmlFor="fer-rec">Repete todo ano na mesma data</label>
          </div>
          {pedeMotivoForm && (
            <div className="campo aviso-encerrado">
              <label htmlFor="fer-motivo">Motivo da alteração (período encerrado)</label>
              <textarea id="fer-motivo" rows={2} maxLength={500} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
            </div>
          )}
          {erroForm && <p className="erro-campo" role="alert">{erroForm}</p>}
          <div className="acoes">
            <button type="submit" className="botao botao-primario" disabled={ocupado}>Salvar</button>
            <button type="button" className="botao" onClick={() => setForm(null)}>Cancelar</button>
          </div>
        </form>
      )}

      {!lista ? (
        <Carregando />
      ) : lista.length === 0 ? (
        <p className="texto-suave">Nenhum feriado cadastrado em {ano}.</p>
      ) : (
        <div className="tabela-rolagem">
          <table className="tabela">
            <caption className="sr-only">Feriados de {ano}</caption>
            <thead>
              <tr>
                <th scope="col">Data</th>
                <th scope="col">Descrição</th>
                <th scope="col">Abrangência</th>
                <th scope="col">CRAS</th>
                <th scope="col">Detalhes</th>
                <th scope="col">Ações</th>
              </tr>
            </thead>
            <tbody>
              {lista.map((f) => (
                <tr key={f.id}>
                  <td>{isoParaBR(f.data)} <small className="texto-suave">({diaSemana(f.data)})</small></td>
                  <td>{f.descricao}</td>
                  <td>{ROTULO_ABRANGENCIA[f.abrangencia]}</td>
                  <td>{nomeCras(f.cras_id)}</td>
                  <td>{[f.meio_periodo ? 'Meio período' : null, f.recorrente ? 'Todo ano' : null].filter(Boolean).join(' · ') || '—'}</td>
                  <td className="acoes-tabela">
                    {desativando?.id === f.id ? (
                      <div className="confirmar-inline">
                        {pedeMotivoDesativar && (
                          <>
                            <label htmlFor={`fer-mot-${f.id}`}>Motivo (período encerrado)</label>
                            <input id={`fer-mot-${f.id}`} type="text" maxLength={500} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
                          </>
                        )}
                        <button type="button" className="botao botao-pequeno botao-perigo" disabled={ocupado} onClick={() => void confirmarDesativar()}>Confirmar remoção</button>
                        <button type="button" className="botao botao-pequeno" onClick={() => setDesativando(null)}>Cancelar</button>
                      </div>
                    ) : (
                      <>
                        <button type="button" className="botao botao-pequeno" onClick={() => abrir(f)}>Editar</button>
                        <button type="button" className="botao botao-pequeno" onClick={() => { setDesativando(f); setMotivo(''); setForm(null); }}>Remover</button>
                      </>
                    )}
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
