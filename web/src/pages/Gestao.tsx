import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import CampoData from '../components/CampoData';
import Carregando from '../components/Carregando';
import Mensagem from '../components/Mensagem';
import PainelDesempenho from '../components/gestao/PainelDesempenho';
import GestaoMetas from '../components/gestao/GestaoMetas';
import { useAuth } from '../lib/auth';
import { hojeISO, isoParaBR } from '../lib/datas';
import { baixarCSV } from '../lib/csv';
import { csvDesempenho, csvDiario, csvHorario, csvPorTipo, csvProgresso } from '../lib/exportarGestao';
import { ROTULO_PRESET, erroPeriodo, inicioDoMes, periodoDoPreset, presetDoPeriodo, type Preset } from '../lib/gestao';
import { montarVisao } from '../lib/visaoGestao';
import { useDadosGestao } from '../hooks/useDadosGestao';
import { queryDoFiltro, useFiltroGestao } from '../hooks/useFiltroGestao';

/** Página "Gestão" (admin e coordenador): desempenho, metas e exportação (ARQUITETURA.md 10.3). */
export default function Gestao() {
  const { perfil } = useAuth();
  const { f, filtro, atualizar, crasLista, perfis, tipos, admin } = useFiltroGestao(perfil);
  const hoje = hojeISO();
  const erroFiltro = erroPeriodo(f.inicio, f.fim);
  const dados = useDadosGestao(erroFiltro ? null : filtro);
  const preset = presetDoPeriodo(f.inicio, f.fim, hoje);

  const visao = useMemo(
    () =>
      montarVisao({
        diario: dados.diario,
        horario: dados.horario,
        porTipo: dados.porTipo,
        metas: dados.metas,
        perfis,
        tipos,
        inicio: filtro.inicio,
        fim: filtro.fim,
        cras: filtro.cras,
        funcionario: filtro.funcionario,
        hoje,
      }),
    [dados.diario, dados.horario, dados.porTipo, dados.metas, perfis, tipos, filtro, hoje],
  );

  const funcionariosFiltro = perfis
    .filter((p) => p.papel !== 'admin' && (!filtro.cras || p.cras_id === filtro.cras))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  const crasFixo = crasLista.find((c) => c.id === perfil?.cras_id)?.nome ?? 'Meu CRAS';
  const sufixo = `${f.inicio}_a_${f.fim}`;

  function escolherPreset(p: Preset) {
    if (p === 'personalizado') {
      document.getElementById('g-inicio')?.focus();
      return;
    }
    atualizar(periodoDoPreset(p, hoje));
  }

  if (!perfil) return null;

  return (
    <>
      <section className="cartao" aria-labelledby="titulo-gestao">
        <div className="titulo-com-acao">
          <h2 id="titulo-gestao">Gestão</h2>
          <Link className="botao" to={`/gestao/relatorio?${queryDoFiltro(f)}`}>
            Relatório para impressão / PDF
          </Link>
        </div>
        <p className="texto-suave texto-pequeno">
          Desempenho da equipe, metas individuais e exportação. Período de até 366 dias. Feriados e ausências ainda não são descontados das metas.
        </p>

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
              <button type="button" className="botao botao-pequeno" disabled={visao.progresso.length === 0} onClick={() => baixarCSV(`metas_periodo_${sufixo}.csv`, csvProgresso(visao.progresso, visao.nomes, visao.nomesTipos))}>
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
      </section>

      <GestaoMetas
        perfil={perfil}
        crasLista={crasLista}
        perfis={perfis}
        tipos={tipos}
        crasFiltro={filtro.cras}
        mesInicial={inicioDoMes(f.fim)}
        onAlterado={dados.recarregar}
      />
    </>
  );
}
