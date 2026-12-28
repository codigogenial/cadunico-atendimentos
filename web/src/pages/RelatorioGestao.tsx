import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import Carregando from '../components/Carregando';
import Mensagem from '../components/Mensagem';
import PainelDesempenho from '../components/gestao/PainelDesempenho';
import { useAuth } from '../lib/auth';
import { formatarDataHora, hojeISO, isoParaBR } from '../lib/datas';
import { erroPeriodo } from '../lib/gestao';
import { montarVisao } from '../lib/visaoGestao';
import { useDadosGestao } from '../hooks/useDadosGestao';
import { queryDoFiltro, useFiltroGestao } from '../hooks/useFiltroGestao';

/**
 * Relatório de gestão para impressão / PDF (/gestao/relatorio?inicio=&fim=&cras=&func=).
 * O CSS @media print esconde a barra lateral, o topo e os botões; o navegador salva em PDF.
 */
export default function RelatorioGestao() {
  const { perfil } = useAuth();
  const { f, filtro, crasLista, perfis, tipos, admin } = useFiltroGestao(perfil);
  const erroFiltro = erroPeriodo(f.inicio, f.fim);
  const dados = useDadosGestao(erroFiltro ? null : filtro);
  const emitidoEm = useMemo(() => formatarDataHora(new Date().toISOString()), []);
  const hoje = hojeISO();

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

  const nomeCras = filtro.cras ? crasLista.find((c) => c.id === filtro.cras)?.nome ?? 'CRAS' : 'Todos os CRAS';
  const nomeFuncionario = filtro.funcionario ? perfis.find((p) => p.id === filtro.funcionario)?.nome ?? 'Funcionário' : null;

  return (
    <article className="cartao relatorio" aria-labelledby="titulo-relatorio">
      <div className="acoes nao-imprimir">
        <button type="button" className="botao botao-primario" onClick={() => window.print()} disabled={!dados.carregado || dados.carregando}>
          Imprimir / Salvar PDF
        </button>
        <Link className="botao" to={`/gestao?${queryDoFiltro(f)}`}>Voltar para Gestão</Link>
      </div>

      <header className="relatorio-cabecalho">
        <p className="relatorio-orgao">CadÚnico · Carnaubal-CE</p>
        <h2 id="titulo-relatorio">Relatório de gestão — desempenho e metas</h2>
        <dl className="relatorio-dados">
          <div><dt>Período</dt><dd>{isoParaBR(filtro.inicio)} a {isoParaBR(filtro.fim)}</dd></div>
          <div><dt>CRAS</dt><dd>{admin ? nomeCras : crasLista.find((c) => c.id === perfil?.cras_id)?.nome ?? 'Meu CRAS'}</dd></div>
          {nomeFuncionario && <div><dt>Funcionário</dt><dd>{nomeFuncionario}</dd></div>}
          <div><dt>Emitido em</dt><dd>{emitidoEm}{perfil ? ` por ${perfil.nome}` : ''}</dd></div>
        </dl>
      </header>

      {erroFiltro && <Mensagem msg={{ tipo: 'erro', texto: erroFiltro }} />}
      {dados.erro && <Mensagem msg={{ tipo: 'erro', texto: dados.erro }} />}
      {dados.carregando && !dados.carregado && <Carregando texto="Montando relatório…" />}
      {dados.carregado && <PainelDesempenho visao={visao} mostrarCras={admin && !filtro.cras} impressao />}

      <footer className="relatorio-rodape">
        Documento com dados pessoais de servidores — uso interno (LGPD). Desenvolvido por Código Genial.
      </footer>
    </article>
  );
}
