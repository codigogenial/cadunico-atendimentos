import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import Mensagem, { type MensagemEstado } from '../Mensagem';
import Avatar from '../Avatar';
import {
  atualizarAlvo,
  atualizarMeta,
  criarMeta,
  excluirMeta,
  inserirMetas,
  listarMetas,
  mensagemErroMeta,
  metasParaCopiar,
  type DadosMeta,
} from '../../lib/dadosGestao';
import {
  ROTULO_INDICADOR,
  chaveMeta,
  formatarDecimal,
  formatarValorIndicador,
  inicioDoMes,
  lerAlvo,
  mesAnterior,
  metaDiaria,
  nomeMes,
  numero,
  proximoMes,
  type Indicador,
  type Meta,
} from '../../lib/gestao';
import { baixarCSV } from '../../lib/csv';
import { csvMetas } from '../../lib/exportarGestao';
import type { Cras, Perfil, TipoAtendimento } from '../../lib/types';

interface Props {
  perfil: Perfil;
  crasLista: Cras[];
  /** Perfis visíveis (RLS): admin todos; coordenador os do seu CRAS. */
  perfis: Perfil[];
  tipos: TipoAtendimento[];
  /** CRAS escolhido no filtro da página (sugestão para "Aplicar a todos"). */
  crasFiltro: string | null;
  /** Mês inicial ('AAAA-MM-01'). */
  mesInicial: string;
  /** Avisado depois de qualquer gravação (para recarregar o desempenho). */
  onAlterado?: () => void;
}

interface Rascunho {
  id: string | null;
  funcionario_id: string;
  indicador: Indicador;
  tipo: string;
  alvo: string;
  observacao: string;
}

interface Aplicacao {
  cras: string;
  indicador: Indicador;
  tipo: string;
  alvo: string;
  observacao: string;
  substituir: boolean;
}

const RASCUNHO_VAZIO: Rascunho = { id: null, funcionario_id: '', indicador: 'atendimentos', tipo: '', alvo: '', observacao: '' };

/**
 * Quem pode receber meta do usuário: admin qualquer pessoa; coordenador só pessoas do seu CRAS
 * (funcionários ou outros coordenadores), nunca a si mesmo. Espelha o trigger metas_antes_gravar.
 */
export function podeDefinirMeta(usuario: Perfil, alvo: Pick<Perfil, 'id' | 'cras_id'> | undefined): boolean {
  if (!alvo) return false;
  if (usuario.papel === 'admin') return true;
  return usuario.papel === 'coordenador' && alvo.id !== usuario.id && !!usuario.cras_id && alvo.cras_id === usuario.cras_id;
}

export default function GestaoMetas({ perfil, crasLista, perfis, tipos, crasFiltro, mesInicial, onAlterado }: Props) {
  const admin = perfil.papel === 'admin';
  const [mes, setMes] = useState(inicioDoMes(mesInicial));
  const [metas, setMetas] = useState<Meta[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [msg, setMsg] = useState<MensagemEstado | null>(null);
  const [rascunho, setRascunho] = useState<Rascunho | null>(null);
  const [aplicar, setAplicar] = useState<Aplicacao | null>(null);
  const [erroForm, setErroForm] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [excluindo, setExcluindo] = useState<string | null>(null);

  const porId = useMemo(() => new Map(perfis.map((p) => [p.id, p])), [perfis]);
  const nomes = useMemo(() => new Map(perfis.map((p) => [p.id, p.nome])), [perfis]);
  const nomesTipos = useMemo(() => new Map(tipos.map((t) => [t.id, t.descricao])), [tipos]);
  const elegiveis = useMemo(
    () =>
      perfis
        .filter((p) => p.ativo && p.papel !== 'admin' && !!p.cras_id && podeDefinirMeta(perfil, p))
        .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')),
    [perfis, perfil],
  );
  const permitido = useCallback((id: string) => podeDefinirMeta(perfil, porId.get(id)), [perfil, porId]);

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      setMetas(await listarMetas([mes]));
    } catch (e) {
      setMsg({ tipo: 'erro', texto: `Não foi possível carregar as metas. ${mensagemErroMeta(e)}` });
    } finally {
      setCarregando(false);
    }
  }, [mes]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  // Coordenador não vê (nem edita) a própria meta nesta lista.
  const visiveis = useMemo(
    () =>
      metas
        .filter((m) => admin || m.funcionario_id !== perfil.id)
        .sort(
          (a, b) =>
            (nomes.get(a.funcionario_id) ?? '').localeCompare(nomes.get(b.funcionario_id) ?? '', 'pt-BR') ||
            a.indicador.localeCompare(b.indicador) ||
            (a.tipo_id ?? 0) - (b.tipo_id ?? 0),
        ),
    [metas, admin, perfil.id, nomes],
  );

  function fecharFormularios() {
    setRascunho(null);
    setAplicar(null);
    setErroForm(null);
  }

  function depoisDeGravar(texto: string) {
    setMsg({ tipo: 'sucesso', texto });
    void carregar();
    onAlterado?.();
  }

  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (!rascunho) return;
    setErroForm(null);
    if (!rascunho.funcionario_id) return setErroForm('Escolha o funcionário.');
    if (!permitido(rascunho.funcionario_id)) return setErroForm('Você não pode definir a meta deste funcionário.');
    const alvo = lerAlvo(rascunho.alvo);
    if (typeof alvo === 'string') return setErroForm(alvo);
    if (rascunho.observacao.length > 500) return setErroForm('A observação deve ter no máximo 500 caracteres.');
    const dados: DadosMeta = {
      funcionario_id: rascunho.funcionario_id,
      mes,
      indicador: rascunho.indicador,
      tipo_id: rascunho.tipo ? Number(rascunho.tipo) : null,
      alvo,
      observacao: rascunho.observacao,
    };
    if (metas.some((m) => m.id !== rascunho.id && chaveMeta(m) === chaveMeta(dados)))
      return setErroForm('Já existe uma meta deste indicador (e tipo) para este funcionário neste mês. Edite a meta existente.');
    setSalvando(true);
    try {
      if (rascunho.id) await atualizarMeta(rascunho.id, dados);
      else await criarMeta(dados);
      const editou = !!rascunho.id;
      setRascunho(null);
      depoisDeGravar(editou ? 'Meta atualizada.' : 'Meta criada.');
    } catch (err) {
      setErroForm(mensagemErroMeta(err));
    } finally {
      setSalvando(false);
    }
  }

  async function excluir(id: string) {
    setSalvando(true);
    try {
      await excluirMeta(id);
      setExcluindo(null);
      depoisDeGravar('Meta excluída.');
    } catch (err) {
      setMsg({ tipo: 'erro', texto: mensagemErroMeta(err) });
    } finally {
      setSalvando(false);
    }
  }

  async function copiarAnterior() {
    setMsg(null);
    setSalvando(true);
    const anterior = mesAnterior(mes);
    try {
      const anteriores = await listarMetas([anterior]);
      const novas = metasParaCopiar(anteriores, metas, mes, permitido);
      if (anteriores.length === 0) {
        setMsg({ tipo: 'info', texto: `Não há metas em ${nomeMes(anterior)} para copiar.` });
      } else if (novas.length === 0) {
        setMsg({ tipo: 'info', texto: `Todas as metas de ${nomeMes(anterior)} que você pode definir já existem em ${nomeMes(mes)}.` });
      } else {
        await inserirMetas(novas);
        depoisDeGravar(`${novas.length} meta(s) copiada(s) de ${nomeMes(anterior)}. As que já existiam foram mantidas.`);
      }
    } catch (err) {
      setMsg({ tipo: 'erro', texto: `Não foi possível copiar as metas. ${mensagemErroMeta(err)}` });
      void carregar();
    } finally {
      setSalvando(false);
    }
  }

  async function aplicarTodos(e: FormEvent) {
    e.preventDefault();
    if (!aplicar) return;
    setErroForm(null);
    if (!aplicar.cras) return setErroForm('Escolha o CRAS.');
    const alvo = lerAlvo(aplicar.alvo);
    if (typeof alvo === 'string') return setErroForm(alvo);
    const tipoId = aplicar.tipo ? Number(aplicar.tipo) : null;
    const destino = elegiveis.filter((p) => p.cras_id === aplicar.cras);
    if (destino.length === 0) return setErroForm('Nenhuma pessoa ativa neste CRAS pode receber a meta.');
    const existentes = new Map(metas.map((m) => [chaveMeta(m), m]));
    const novas: DadosMeta[] = [];
    const atualizar: string[] = [];
    let mantidas = 0;
    for (const p of destino) {
      const dados: DadosMeta = { funcionario_id: p.id, mes, indicador: aplicar.indicador, tipo_id: tipoId, alvo, observacao: aplicar.observacao };
      const atual = existentes.get(chaveMeta(dados));
      if (!atual) novas.push(dados);
      else if (aplicar.substituir) atualizar.push(atual.id);
      else mantidas++;
    }
    setSalvando(true);
    try {
      await inserirMetas(novas);
      await atualizarAlvo(atualizar, alvo, aplicar.observacao);
      setAplicar(null);
      depoisDeGravar(
        `Meta aplicada: ${novas.length} criada(s)${atualizar.length ? `, ${atualizar.length} atualizada(s)` : ''}${mantidas ? `, ${mantidas} mantida(s) (já existiam)` : ''}.`,
      );
    } catch (err) {
      setErroForm(mensagemErroMeta(err));
      void carregar();
    } finally {
      setSalvando(false);
    }
  }

  function exportar() {
    baixarCSV(`metas_${mes.slice(0, 7)}.csv`, csvMetas(visiveis, nomes, nomesTipos));
  }

  const crasDoCoordenador = perfil.cras_id ?? '';
  const nomeCras = (id: string) => crasLista.find((c) => c.id === id)?.nome ?? 'Meu CRAS';
  const opcoesFuncionario =
    rascunho?.id && !elegiveis.some((p) => p.id === rascunho.funcionario_id)
      ? [...elegiveis, porId.get(rascunho.funcionario_id)].filter((p): p is Perfil => !!p)
      : elegiveis;
  const alvoDigitado = rascunho ? lerAlvo(rascunho.alvo) : null;

  return (
    <section className="cartao" aria-labelledby="titulo-metas">
      <div className="titulo-com-acao">
        <h2 id="titulo-metas">Metas individuais</h2>
        <div className="seletor-mes" role="group" aria-label="Mês das metas">
          <button type="button" className="botao-icone" aria-label="Mês anterior" onClick={() => setMes(mesAnterior(mes))}>‹</button>
          <span className="seletor-mes-nome" aria-live="polite">{nomeMes(mes)}</span>
          <button type="button" className="botao-icone" aria-label="Próximo mês" onClick={() => setMes(proximoMes(mes))}>›</button>
        </div>
      </div>
      <p className="texto-suave texto-pequeno">
        Metas mensais por pessoa. Meta diária = alvo ÷ dias úteis (seg–sex) do mês. Feriados e ausências ainda não são descontados.
        {!admin && ' Como coordenador(a), você define metas das pessoas do seu CRAS; a sua própria meta é definida pelo administrador.'}
      </p>

      <Mensagem msg={msg} onFechar={() => setMsg(null)} />

      <div className="acoes">
        <button
          type="button"
          className="botao botao-primario"
          disabled={salvando || elegiveis.length === 0}
          onClick={() => {
            fecharFormularios();
            setRascunho({ ...RASCUNHO_VAZIO });
          }}
        >
          Nova meta
        </button>
        <button type="button" className="botao" disabled={salvando} onClick={() => void copiarAnterior()}>
          Copiar metas do mês anterior
        </button>
        <button
          type="button"
          className="botao"
          disabled={salvando || elegiveis.length === 0}
          onClick={() => {
            fecharFormularios();
            setAplicar({ cras: admin ? crasFiltro ?? '' : crasDoCoordenador, indicador: 'atendimentos', tipo: '', alvo: '', observacao: '', substituir: false });
          }}
        >
          Aplicar a todos do CRAS
        </button>
        <button type="button" className="botao" disabled={visiveis.length === 0} onClick={exportar}>
          Exportar metas (CSV)
        </button>
      </div>

      {rascunho && (
        <form className="form-meta" onSubmit={(e) => void salvar(e)} aria-labelledby="titulo-form-meta" noValidate>
          <h3 id="titulo-form-meta">{rascunho.id ? 'Editar meta' : 'Nova meta'} — {nomeMes(mes)}</h3>
          <div className="grade-form-meta">
            <div className="campo">
              <label htmlFor="meta-func">Funcionário <span className="obrigatorio">*</span></label>
              <select id="meta-func" value={rascunho.funcionario_id} disabled={!!rascunho.id} onChange={(e) => setRascunho({ ...rascunho, funcionario_id: e.target.value })}>
                <option value="">Selecione…</option>
                {opcoesFuncionario.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nome}
                    {admin && p.cras_id ? ` — ${nomeCras(p.cras_id)}` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div className="campo">
              <label htmlFor="meta-ind">Indicador <span className="obrigatorio">*</span></label>
              <select id="meta-ind" value={rascunho.indicador} onChange={(e) => setRascunho({ ...rascunho, indicador: e.target.value as Indicador })}>
                <option value="atendimentos">{ROTULO_INDICADOR.atendimentos}</option>
                <option value="horas">{ROTULO_INDICADOR.horas}</option>
              </select>
            </div>
            <div className="campo">
              <label htmlFor="meta-tipo">Tipo de atendimento</label>
              <select id="meta-tipo" value={rascunho.tipo} onChange={(e) => setRascunho({ ...rascunho, tipo: e.target.value })}>
                <option value="">Todos os tipos</option>
                {tipos.map((t) => (
                  <option key={t.id} value={String(t.id)}>{t.descricao}</option>
                ))}
              </select>
            </div>
            <div className="campo">
              <label htmlFor="meta-alvo">
                Alvo mensal ({rascunho.indicador === 'horas' ? 'horas' : 'atendimentos'}) <span className="obrigatorio">*</span>
              </label>
              <input
                id="meta-alvo"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={rascunho.alvo}
                aria-describedby="dica-meta-alvo"
                onChange={(e) => setRascunho({ ...rascunho, alvo: e.target.value })}
              />
              <span id="dica-meta-alvo" className="texto-suave texto-pequeno">
                {typeof alvoDigitado === 'number'
                  ? `Meta diária: ${formatarValorIndicador(rascunho.indicador, metaDiaria(alvoDigitado, mes))}`
                  : 'Maior que 0 e até 100.000.'}
              </span>
            </div>
          </div>
          <div className="campo">
            <label htmlFor="meta-obs">Observação</label>
            <textarea id="meta-obs" rows={2} maxLength={500} value={rascunho.observacao} onChange={(e) => setRascunho({ ...rascunho, observacao: e.target.value })} />
          </div>
          {erroForm && <p className="erro-campo" role="alert">{erroForm}</p>}
          <div className="acoes">
            <button type="submit" className="botao botao-primario" disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar meta'}</button>
            <button type="button" className="botao" onClick={fecharFormularios}>Cancelar</button>
          </div>
        </form>
      )}

      {aplicar && (
        <form className="form-meta" onSubmit={(e) => void aplicarTodos(e)} aria-labelledby="titulo-aplicar" noValidate>
          <h3 id="titulo-aplicar">Aplicar a todos do CRAS — {nomeMes(mes)}</h3>
          <div className="grade-form-meta">
            <div className="campo">
              <label htmlFor="ap-cras">CRAS <span className="obrigatorio">*</span></label>
              {admin ? (
                <select id="ap-cras" value={aplicar.cras} onChange={(e) => setAplicar({ ...aplicar, cras: e.target.value })}>
                  <option value="">Selecione…</option>
                  {crasLista.filter((c) => c.ativo).map((c) => (
                    <option key={c.id} value={c.id}>{c.nome}</option>
                  ))}
                </select>
              ) : (
                <input id="ap-cras" type="text" readOnly value={nomeCras(crasDoCoordenador)} />
              )}
            </div>
            <div className="campo">
              <label htmlFor="ap-ind">Indicador</label>
              <select id="ap-ind" value={aplicar.indicador} onChange={(e) => setAplicar({ ...aplicar, indicador: e.target.value as Indicador })}>
                <option value="atendimentos">{ROTULO_INDICADOR.atendimentos}</option>
                <option value="horas">{ROTULO_INDICADOR.horas}</option>
              </select>
            </div>
            <div className="campo">
              <label htmlFor="ap-tipo">Tipo de atendimento</label>
              <select id="ap-tipo" value={aplicar.tipo} onChange={(e) => setAplicar({ ...aplicar, tipo: e.target.value })}>
                <option value="">Todos os tipos</option>
                {tipos.map((t) => (
                  <option key={t.id} value={String(t.id)}>{t.descricao}</option>
                ))}
              </select>
            </div>
            <div className="campo">
              <label htmlFor="ap-alvo">Alvo mensal <span className="obrigatorio">*</span></label>
              <input id="ap-alvo" type="text" inputMode="decimal" autoComplete="off" value={aplicar.alvo} onChange={(e) => setAplicar({ ...aplicar, alvo: e.target.value })} />
            </div>
          </div>
          <div className="campo">
            <label htmlFor="ap-obs">Observação</label>
            <textarea id="ap-obs" rows={2} maxLength={500} value={aplicar.observacao} onChange={(e) => setAplicar({ ...aplicar, observacao: e.target.value })} />
          </div>
          <label className="check-inline">
            <input type="checkbox" checked={aplicar.substituir} onChange={(e) => setAplicar({ ...aplicar, substituir: e.target.checked })} />
            Substituir o alvo de quem já tem esta meta no mês
          </label>
          <p className="texto-suave texto-pequeno">
            Recebem a meta: {aplicar.cras ? `${elegiveis.filter((p) => p.cras_id === aplicar.cras).length} pessoa(s) ativa(s) do CRAS` : 'escolha o CRAS'}
            {!admin && ' (exceto você)'}.
          </p>
          {erroForm && <p className="erro-campo" role="alert">{erroForm}</p>}
          <div className="acoes">
            <button type="submit" className="botao botao-primario" disabled={salvando}>{salvando ? 'Aplicando…' : 'Aplicar meta'}</button>
            <button type="button" className="botao" onClick={fecharFormularios}>Cancelar</button>
          </div>
        </form>
      )}

      {carregando ? (
        <p className="texto-suave">Carregando metas…</p>
      ) : visiveis.length === 0 ? (
        <p className="vazio">Nenhuma meta em {nomeMes(mes)}.</p>
      ) : (
        <div className="tabela-rolagem">
          <table className="tabela">
            <caption className="sr-only">Metas de {nomeMes(mes)}</caption>
            <thead>
              <tr>
                <th scope="col">Funcionário</th>
                <th scope="col">Indicador</th>
                <th scope="col">Tipo</th>
                <th scope="col" className="num">Alvo mensal</th>
                <th scope="col" className="num">Meta diária</th>
                <th scope="col">Observação</th>
                <th scope="col"><span className="sr-only">Ações</span></th>
              </tr>
            </thead>
            <tbody>
              {visiveis.map((m) => {
                const nome = nomes.get(m.funcionario_id) ?? 'Funcionário';
                const pode = permitido(m.funcionario_id);
                const descricao = `${nome} (${ROTULO_INDICADOR[m.indicador]})`;
                return (
                  <tr key={m.id}>
                    <th scope="row" className="celula-pessoa">
                      <Avatar nome={nome} path={porId.get(m.funcionario_id)?.avatar_path} tamanho="p" decorativo />
                      <span>{nome}</span>
                    </th>
                    <td>{ROTULO_INDICADOR[m.indicador]}</td>
                    <td>{m.tipo_id === null ? 'Todos' : nomesTipos.get(Number(m.tipo_id)) ?? `Tipo ${m.tipo_id}`}</td>
                    <td className="num">{formatarValorIndicador(m.indicador, numero(m.alvo))}</td>
                    <td className="num">{formatarValorIndicador(m.indicador, metaDiaria(numero(m.alvo), mes))}</td>
                    <td className="texto-quebra">{m.observacao}</td>
                    <td className="acoes-tabela">
                      {pode && excluindo !== m.id && (
                        <>
                          <button
                            type="button"
                            className="botao botao-pequeno"
                            aria-label={`Editar meta de ${descricao}`}
                            onClick={() => {
                              fecharFormularios();
                              setRascunho({
                                id: m.id,
                                funcionario_id: m.funcionario_id,
                                indicador: m.indicador,
                                tipo: m.tipo_id === null ? '' : String(m.tipo_id),
                                alvo: formatarDecimal(numero(m.alvo), 2).replace(/\./g, ''),
                                observacao: m.observacao ?? '',
                              });
                            }}
                          >
                            Editar
                          </button>
                          <button type="button" className="botao botao-pequeno" aria-label={`Excluir meta de ${descricao}`} onClick={() => setExcluindo(m.id)}>
                            Excluir
                          </button>
                        </>
                      )}
                      {excluindo === m.id && (
                        <>
                          <button type="button" className="botao botao-perigo botao-pequeno" disabled={salvando} onClick={() => void excluir(m.id)}>
                            Confirmar exclusão
                          </button>
                          <button type="button" className="botao botao-pequeno" onClick={() => setExcluindo(null)}>Cancelar</button>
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
