import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import CampoData from '../components/CampoData';
import Carregando from '../components/Carregando';
import Mensagem from '../components/Mensagem';
import PainelDesempenho from '../components/gestao/PainelDesempenho';
import GestaoMetas from '../components/gestao/GestaoMetas';
import AlertasAtencao from '../components/gestao/AlertasAtencao';
import TabelaAusencias from '../components/gestao/TabelaAusencias';
import { useAuth } from '../lib/auth';
import { hojeISO, isoParaBR } from '../lib/datas';
import { baixarCSV } from '../lib/csv';
import { csvDesempenho, csvDiario, csvHorario, csvMetasPeriodo, csvPorTipo } from '../lib/exportarGestao';
import { buscarAlertas, mensagemErroGestao } from '../lib/dadosGestao';
import { ROTULO_PRESET, erroPeriodo, inicioDoMes, periodoDoPreset, presetDoPeriodo, type Preset } from '../lib/gestao';
import { montarVisao } from '../lib/visaoGestao';
import { useDadosGestao } from '../hooks/useDadosGestao';
import { queryDoFiltro, useFiltroGestao } from '../hooks/useFiltroGestao';
import type { AlertaGestao } from '../lib/types';

type Aba = 'desempenho' | 'metas' | 'equipe';

const ABAS: { id: Aba; rotulo: string }[] = [
  { id: 'desempenho', rotulo: 'Desempenho' },
  { id: 'metas', rotulo: 'Metas' },
  { id: 'equipe', rotulo: 'Equipe e ausências' },
];

/** Página "Gestão" (admin e coordenador): alertas, desempenho, metas, ausências e exportação (ARQUITETURA.md 10.3 e 11.8). */
export default function Gestao() {
  const { perfil } = useAuth();
  const { f, filtro, atualizar, crasLista, perfis, tipos, admin } = useFiltroGestao(perfil);
  const hoje = hojeISO();
  const erroFiltro = erroPeriodo(f.inicio, f.fim);
  const dados = useDadosGestao(erroFiltro ? null : filtro);
  const preset = presetDoPeriodo(f.inicio, f.fim, hoje);
  const [aba, setAba] = useState<Aba>('desempenho');
  const [alertas, setAlertas] = useState<AlertaGestao[] | null>(null);
  const [erroAlertas, setErroAlertas] = useState<string | null>(null);

  // "Precisa de atenção": UMA chamada ao abrir a Gestão (sem polling). Admin recebe todos os CRAS e
  // filtra na tela; coordenador recebe só o seu CRAS (RLS + p_cras).
  const crasAlertas = admin ? null : perfil?.cras_id ?? null;
  useEffect(() => {
    if (!perfil) return;
    let vivo = true;
    buscarAlertas(crasAlertas)
      .then((a) => vivo && setAlertas(a))
      .catch((e) => {
        if (!vivo) return;
        setAlertas([]);
        setErroAlertas(`Não foi possível verificar os alertas. ${mensagemErroGestao(e)}`);
      });
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [perfil?.id]);

  const visao = useMemo(
    () =>
      montarVisao({
        diario: dados.diario,
        horario: dados.horario,
        porTipo: dados.porTipo,
        metasServidor: dados.metasServidor,
        dias: dados.dias,
        comTempo: dados.comTempo,
        perfis,
        tipos,
        inicio: filtro.inicio,
        fim: filtro.fim,
        cras: filtro.cras,
        funcionario: filtro.funcionario,
        hoje,
      }),
    [dados.diario, dados.horario, dados.porTipo, dados.metasServidor, dados.dias, dados.comTempo, perfis, tipos, filtro, hoje],
  );

  const funcionariosFiltro = perfis
    .filter((p) => p.papel !== 'admin' && (!filtro.cras || p.cras_id === filtro.cras))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  const crasFixo = crasLista.find((c) => c.id === perfil?.cras_id)?.nome ?? 'Meu CRAS';
  const sufixo = `${f.inicio}_a_${f.fim}`;
  const linkMensal = `/gestao/relatorio-mensal?${new URLSearchParams({ mes: inicioDoMes(f.fim).slice(0, 7), cras: admin ? f.cras || 'todos' : perfil?.cras_id ?? 'todos' }).toString()}`;

  function escolherPreset(p: Preset) {
    if (p === 'personalizado') {
      document.getElementById('g-inicio')?.focus();
      return;
    }
    atualizar(periodoDoPreset(p, hoje));
  }

  function verFuncionario(id: string) {
    const alerta = alertas?.find((a) => a.funcionario_id === id);
    atualizar({ ...periodoDoPreset('este_mes', hoje), func: id, ...(admin && alerta?.cras_id ? { cras: alerta.cras_id } : {}) });
    setAba('desempenho');
    window.setTimeout(() => document.getElementById('tabela-desempenho')?.scrollIntoView?.({ block: 'start' }), 50);
  }

  if (!perfil) return null;

  return (
    <>
      <section className="cartao" aria-labelledby="titulo-gestao">
        <div className="titulo-com-acao">
          <h2 id="titulo-gestao">Gestão</h2>
          <div className="acoes acoes-titulo">
            <Link className="botao botao-primario" to={linkMensal}>
              Relatório mensal
            </Link>
            <Link className="botao" to={`/gestao/relatorio?${queryDoFiltro(f)}`}>
              Relatório para impressão / PDF
            </Link>
          </div>
        </div>
        <p className="texto-suave texto-pequeno">
          Desempenho da equipe, metas, ausências e exportação. Período de até 366 dias. As metas são ajustadas pelos dias disponíveis de cada
          servidor (feriados e ausências descontados).
        </p>

        <div className="abas" role="tablist" aria-label="Seções da gestão">
          {ABAS.map((a) => (
            <button
              key={a.id}
              type="button"
              role="tab"
              id={`aba-g-${a.id}`}
              aria-selected={aba === a.id}
              aria-controls={`painel-g-${a.id}`}
              className={aba === a.id ? 'aba ativa' : 'aba'}
              onClick={() => setAba(a.id)}
            >
              {a.rotulo}
            </button>
          ))}
        </div>

        {aba === 'desempenho' && (
          <div role="tabpanel" id="painel-g-desempenho" aria-labelledby="aba-g-desempenho">
            <AlertasAtencao
              alertas={alertas}
              carregando={alertas === null}
              erro={erroAlertas}
              crasFiltro={admin ? filtro.cras : null}
              admin={admin}
              onVerFuncionario={verFuncionario}
              onIrMetas={() => setAba('metas')}
            />

            <form className="filtros filtros-gestao" onSubmit={(e) => e.preventDefault()} aria-label="Filtros">
              <div className="campo">
                <label htmlFor="g-preset">Período</label>
                <select id="g-preset" value={preset} onChange={(e) => escolherPreset(e.target.value as Preset)}>
                  {(Object.keys(ROTULO_PRESET) as Preset[]).map((p) => (
                    <option key={p} value={p}>{ROTULO_PRESET[p]}</option>
                  ))}
                </select>
              </div>
              <CampoData id="g-inicio" rotulo="De" valor={f.inicio} onChange={(v) => v && atualizar({ inicio: v })} />
              <CampoData id="g-fim" rotulo="Até" valor={f.fim} onChange={(v) => v && atualizar({ fim: v })} />
              <div className="campo">
                <label htmlFor="g-cras">CRAS</label>
                {admin ? (
                  <select id="g-cras" value={f.cras} onChange={(e) => atualizar({ cras: e.target.value })}>
                    <option value="">Todos</option>
                    {crasLista.map((c) => (
                      <option key={c.id} value={c.id}>{c.nome}{c.ativo ? '' : ' (inativo)'}</option>
                    ))}
                  </select>
                ) : (
                  <input id="g-cras" type="text" value={crasFixo} readOnly />
                )}
              </div>
              <div className="campo">
                <label htmlFor="g-func">Funcionário</label>
                <select id="g-func" value={f.func} onChange={(e) => atualizar({ func: e.target.value })}>
                  <option value="">Todos</option>
                  {funcionariosFiltro.map((p) => (
                    <option key={p.id} value={p.id}>{p.nome}{p.ativo ? '' : ' (inativo)'}</option>
                  ))}
                </select>
              </div>
            </form>

            {erroFiltro && <Mensagem msg={{ tipo: 'erro', texto: erroFiltro }} />}
            {dados.erro && !erroFiltro && <Mensagem msg={{ tipo: 'erro', texto: dados.erro }} />}

            {!dados.carregado && dados.carregando && <Carregando texto="Carregando desempenho…" />}

            {dados.carregado && (
              <div className={dados.carregando ? 'recarregando' : undefined} aria-busy={dados.carregando || undefined}>
                <p className="texto-suave texto-pequeno periodo-atual">
                  Período: {isoParaBR(filtro.inicio)} a {isoParaBR(filtro.fim)}
                  {dados.carregando && ' — atualizando…'}
                </p>
                <div className="acoes acoes-exportar">
                  <button type="button" className="botao botao-pequeno" disabled={visao.desempenho.length === 0} onClick={() => baixarCSV(`desempenho_${sufixo}.csv`, csvDesempenho(visao.desempenho))}>
                    Desempenho (CSV)
                  </button>
                  <button
                    type="button"
                    className="botao botao-pequeno"
                    disabled={visao.metas.length === 0}
                    onClick={() => baixarCSV(`metas_periodo_${sufixo}.csv`, csvMetasPeriodo(visao.metas, visao.nomes, visao.nomesTipos, visao.mesAtual))}
                  >
                    Metas no período (CSV)
                  </button>
                  <button type="button" className="botao botao-pequeno" disabled={visao.serie.length === 0} onClick={() => baixarCSV(`diario_${sufixo}.csv`, csvDiario(visao.serie))}>
                    Série diária (CSV)
                  </button>
                  <button type="button" className="botao botao-pequeno" disabled={visao.tipos.length === 0} onClick={() => baixarCSV(`por_tipo_${sufixo}.csv`, csvPorTipo(visao.tipos))}>
                    Por tipo (CSV)
                  </button>
                  <button type="button" className="botao botao-pequeno" disabled={visao.matriz.maximo === 0} onClick={() => baixarCSV(`dia_hora_${sufixo}.csv`, csvHorario(visao.matriz))}>
                    Dia × hora (CSV)
                  </button>
                </div>
                <PainelDesempenho visao={visao} mostrarCras={admin && !filtro.cras} />
              </div>
            )}
          </div>
        )}
      </section>

      {aba === 'metas' && (
        <div role="tabpanel" id="painel-g-metas" aria-labelledby="aba-g-metas">
          <GestaoMetas
            perfil={perfil}
            crasLista={crasLista}
            perfis={perfis}
            tipos={tipos}
            crasFiltro={filtro.cras}
            mesInicial={inicioDoMes(f.fim)}
            onAlterado={dados.recarregar}
          />
        </div>
      )}

      {aba === 'equipe' && (
        <div role="tabpanel" id="painel-g-equipe" aria-labelledby="aba-g-equipe">
          <TabelaAusencias
            perfil={perfil}
            perfis={perfis}
            crasLista={crasLista}
            crasFiltro={admin ? filtro.cras : null}
            mesInicial={inicioDoMes(f.fim)}
            onAlterado={dados.recarregar}
          />
        </div>
      )}
    </>
  );
}
