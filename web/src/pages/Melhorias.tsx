import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import Carregando from '../components/Carregando';
import Mensagem from '../components/Mensagem';
import { useAuth } from '../lib/auth';
import { baixarCSV } from '../lib/csv';
import { formatarData, formatarDataHora } from '../lib/datas';
import {
  ROTULO_AREA,
  ROTULO_ESTADO,
  ROTULO_PRIORIDADE,
  ROTULO_TIPO_MELHORIA,
  agruparRoteiro,
  baixarTexto,
  csvMelhorias,
  filtrarMelhorias,
  listarMelhorias,
  markdownRoteiro,
  mensagemErroMelhoria,
  type FiltroBusca,
  type FiltroLista,
} from '../lib/melhorias';
import type { AreaMelhoria, EstadoMelhoria, Melhoria, TipoMelhoria } from '../lib/types';

type Aba = 'minhas' | 'roteiro' | 'triagem' | 'cras';

export function SeloEstado({ estado }: { estado: EstadoMelhoria }) {
  return <span className={`badge badge-estado badge-estado-${estado}`}>{ROTULO_ESTADO[estado]}</span>;
}

function ItemMelhoria({ m, mostrarPrioridade = false }: { m: Melhoria; mostrarPrioridade?: boolean }) {
  return (
    <li className="melhoria-item">
      <div className="melhoria-item-topo">
        <Link to={`/melhorias/${m.numero}`} className="melhoria-titulo">
          <span className="melhoria-numero">#{m.numero}</span> {m.titulo}
        </Link>
        <SeloEstado estado={m.estado} />
      </div>
      <p className="melhoria-meta texto-pequeno texto-suave">
        {ROTULO_TIPO_MELHORIA[m.tipo]} · {ROTULO_AREA[m.area]} · criada em {formatarData(m.created_at)}
        {m.previsao ? ` · previsão: ${m.previsao}` : ''}
        {mostrarPrioridade ? ` · prioridade sugerida: ${ROTULO_PRIORIDADE[m.prioridade_sugerida]}` : ''}
        {m.prioridade_final ? ` · prioridade final: ${ROTULO_PRIORIDADE[m.prioridade_final]}` : ''}
      </p>
    </li>
  );
}

function ListaMelhorias({ lista, vazio, mostrarPrioridade }: { lista: Melhoria[]; vazio: string; mostrarPrioridade?: boolean }) {
  if (lista.length === 0) return <p className="texto-suave">{vazio}</p>;
  return (
    <ul className="lista-melhorias">
      {lista.map((m) => (
        <ItemMelhoria key={m.id} m={m} mostrarPrioridade={mostrarPrioridade} />
      ))}
    </ul>
  );
}

const FILTRO_VAZIO: FiltroLista = { area: '', tipo: '', estado: '', texto: '' };

/** #/melhorias — abas Minhas · Roteiro · Triagem (admin) · Do meu CRAS (coordenador). Sem botão excluir. */
export default function Melhorias() {
  const { perfil } = useAuth();
  const admin = perfil?.papel === 'admin';
  const coord = perfil?.papel === 'coordenador';
  const [params, setParams] = useSearchParams();
  const abas: { id: Aba; rotulo: string }[] = [
    { id: 'minhas', rotulo: 'Minhas solicitações' },
    { id: 'roteiro', rotulo: 'Roteiro' },
    ...(admin ? [{ id: 'triagem' as Aba, rotulo: 'Triagem' }] : []),
    ...(coord ? [{ id: 'cras' as Aba, rotulo: 'Do meu CRAS' }] : []),
  ];
  const pedida = params.get('aba') as Aba | null;
  const aba: Aba = abas.some((a) => a.id === pedida) ? (pedida as Aba) : 'minhas';
  const [lista, setLista] = useState<Melhoria[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<FiltroLista>(FILTRO_VAZIO);

  useEffect(() => {
    if (!perfil) return;
    let vivo = true;
    setLista(null);
    setErro(null);
    const f: FiltroBusca =
      aba === 'minhas'
        ? { solicitante: perfil.id }
        : aba === 'triagem'
          ? { estados: ['recebida', 'aguardando_informacao', 'em_analise'] }
          : aba === 'cras'
            ? { cras: perfil.cras_id ?? undefined }
            : { estados: ['planejada', 'em_desenvolvimento', 'em_testes', 'entregue', 'em_analise', 'aguardando_informacao', 'recebida'] };
    listarMelhorias(f)
      .then((l) => vivo && setLista(l))
      .catch((e) => {
        if (!vivo) return;
        setLista([]);
        setErro(`Não foi possível carregar as solicitações. ${mensagemErroMelhoria(e)}`);
      });
    return () => {
      vivo = false;
    };
  }, [aba, perfil]);

  const filtrada = useMemo(() => filtrarMelhorias(lista ?? [], filtro), [lista, filtro]);
  const roteiro = useMemo(() => agruparRoteiro(filtrada), [filtrada]);
  const triagem = useMemo(() => [...filtrada].sort((a, b) => a.created_at.localeCompare(b.created_at)), [filtrada]);

  function mudarAba(a: Aba) {
    setFiltro(FILTRO_VAZIO);
    setParams(a === 'minhas' ? {} : { aba: a }, { replace: true });
  }

  if (!perfil) return null;

  return (
    <section className="cartao" aria-labelledby="titulo-melhorias">
      <div className="titulo-com-acao">
        <h2 id="titulo-melhorias">Melhorias</h2>
        <Link className="botao botao-primario" to="/melhorias/nova">Nova solicitação</Link>
      </div>
      <p className="texto-suave texto-pequeno">
        Peça correções, melhorias e novas funções e acompanhe o andamento. O roteiro mostra o que está planejado, em desenvolvimento e entregue
        — visível a toda a equipe.
      </p>

      <div className="abas" role="tablist" aria-label="Listas de melhorias">
        {abas.map((a) => (
          <button
            key={a.id}
            type="button"
            role="tab"
            id={`aba-m-${a.id}`}
            aria-selected={aba === a.id}
            aria-controls="painel-melhorias"
            className={aba === a.id ? 'aba ativa' : 'aba'}
            onClick={() => mudarAba(a.id)}
          >
            {a.rotulo}
          </button>
        ))}
      </div>

      <div role="tabpanel" id="painel-melhorias" aria-labelledby={`aba-m-${aba}`}>
        <form className="filtros" onSubmit={(e) => e.preventDefault()} aria-label="Filtrar solicitações">
          <div className="campo">
            <label htmlFor="m-busca">Buscar</label>
            <input id="m-busca" type="search" value={filtro.texto} placeholder="Título ou número" onChange={(e) => setFiltro({ ...filtro, texto: e.target.value })} />
          </div>
          <div className="campo">
            <label htmlFor="m-area">Área</label>
            <select id="m-area" value={filtro.area} onChange={(e) => setFiltro({ ...filtro, area: e.target.value as AreaMelhoria | '' })}>
              <option value="">Todas</option>
              {(Object.keys(ROTULO_AREA) as AreaMelhoria[]).map((a) => (
                <option key={a} value={a}>{ROTULO_AREA[a]}</option>
              ))}
            </select>
          </div>
          <div className="campo">
            <label htmlFor="m-tipo">Tipo</label>
            <select id="m-tipo" value={filtro.tipo} onChange={(e) => setFiltro({ ...filtro, tipo: e.target.value as TipoMelhoria | '' })}>
              <option value="">Todos</option>
              {(Object.keys(ROTULO_TIPO_MELHORIA) as TipoMelhoria[]).map((t) => (
                <option key={t} value={t}>{ROTULO_TIPO_MELHORIA[t]}</option>
              ))}
            </select>
          </div>
          {aba !== 'roteiro' && (
            <div className="campo">
              <label htmlFor="m-estado">Estado</label>
              <select id="m-estado" value={filtro.estado} onChange={(e) => setFiltro({ ...filtro, estado: e.target.value as EstadoMelhoria | '' })}>
                <option value="">Todos</option>
                {(Object.keys(ROTULO_ESTADO) as EstadoMelhoria[]).map((s) => (
                  <option key={s} value={s}>{ROTULO_ESTADO[s]}</option>
                ))}
              </select>
            </div>
          )}
        </form>

        {admin && lista && lista.length > 0 && (
          <div className="acoes acoes-exportar">
            <button type="button" className="botao botao-pequeno" onClick={() => baixarCSV(`melhorias_${aba}.csv`, csvMelhorias(filtrada))}>
              Exportar lista (CSV)
            </button>
            {aba === 'roteiro' && (
              <button
                type="button"
                className="botao botao-pequeno"
                onClick={() => baixarTexto('roteiro_melhorias.md', markdownRoteiro(roteiro, formatarDataHora(new Date().toISOString())))}
              >
                Exportar roteiro (Markdown)
              </button>
            )}
          </div>
        )}

        {erro && <Mensagem msg={{ tipo: 'erro', texto: erro }} />}
        {lista === null && <Carregando texto="Carregando solicitações…" />}

        {lista && aba === 'minhas' && (
          <ListaMelhorias lista={filtrada} vazio="Você ainda não fez nenhuma solicitação (ou nenhuma corresponde ao filtro)." />
        )}
        {lista && aba === 'cras' && <ListaMelhorias lista={filtrada} vazio="Nenhuma solicitação do seu CRAS." />}
        {lista && aba === 'triagem' && (
          <>
            <p className="texto-pequeno texto-suave">
              Recebidas, aguardando informação e em análise — da mais antiga para a mais nova. Abra cada uma para responder, planejar ou recusar.
            </p>
            <ListaMelhorias lista={triagem} vazio="Nada para triar agora." mostrarPrioridade />
          </>
        )}
        {lista && aba === 'roteiro' && (
          <div className="roteiro">
            <section className="roteiro-coluna" aria-labelledby="r-testes">
              <h3 id="r-testes">Em testes <span className="texto-suave">({roteiro.emTestes.length})</span></h3>
              <ListaMelhorias lista={roteiro.emTestes} vazio="Nada em testes." />
            </section>
            <section className="roteiro-coluna" aria-labelledby="r-dev">
              <h3 id="r-dev">Em desenvolvimento <span className="texto-suave">({roteiro.emDesenvolvimento.length})</span></h3>
              <ListaMelhorias lista={roteiro.emDesenvolvimento} vazio="Nada em desenvolvimento." />
            </section>
            <section className="roteiro-coluna" aria-labelledby="r-proximas">
              <h3 id="r-proximas">Próximas</h3>
              {roteiro.proximas.length === 0 ? (
                <p className="texto-suave">Nada planejado.</p>
              ) : (
                roteiro.proximas.map((g) => (
                  <div key={g.previsao} className="roteiro-grupo">
                    <h4>{g.previsao}</h4>
                    <ListaMelhorias lista={g.itens} vazio="" />
                  </div>
                ))
              )}
            </section>
            <section className="roteiro-coluna" aria-labelledby="r-analise">
              <h3 id="r-analise">Em análise <span className="texto-suave">({roteiro.emAnalise.length})</span></h3>
              <ListaMelhorias lista={roteiro.emAnalise} vazio="Nada em análise que você possa ver." />
            </section>
            <section className="roteiro-coluna" aria-labelledby="r-entregues">
              <h3 id="r-entregues">Entregues (últimos 60 dias) <span className="texto-suave">({roteiro.entregues.length})</span></h3>
              <ListaMelhorias lista={roteiro.entregues} vazio="Nenhuma entrega recente." />
            </section>
          </div>
        )}
      </div>
    </section>
  );
}
