import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import Carregando from '../components/Carregando';
import Mensagem from '../components/Mensagem';
import { formatarData } from '../lib/datas';
import { ROTULO_AREA, mensagemErroMelhoria } from '../lib/melhorias';
import { SECOES_MUDANCAS, buscarVersao, listarVersoes, marcarVersaoLida, melhoriasDaVersao, normalizarMudancas } from '../lib/novidades';
import type { Melhoria, Versao } from '../lib/types';

function DetalheVersao({ numero }: { numero: string }) {
  const [v, setV] = useState<Versao | null | undefined>(undefined);
  const [entregas, setEntregas] = useState<Pick<Melhoria, 'id' | 'numero' | 'titulo' | 'area'>[]>([]);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    setV(undefined);
    (async () => {
      try {
        const versao = await buscarVersao(numero);
        if (!vivo) return;
        setV(versao);
        if (!versao) return;
        if (versao.publicada) marcarVersaoLida(versao.id).catch(() => undefined);
        const lista = await melhoriasDaVersao(versao.id).catch(() => []);
        if (vivo) setEntregas(lista);
      } catch (e) {
        if (vivo) {
          setV(null);
          setErro(`Não foi possível carregar a versão. ${mensagemErroMelhoria(e)}`);
        }
      }
    })();
    return () => {
      vivo = false;
    };
  }, [numero]);

  if (v === undefined) return <Carregando texto="Carregando novidades…" />;
  if (!v) {
    return (
      <section className="cartao">
        <h2>Versão não encontrada</h2>
        {erro && <Mensagem msg={{ tipo: 'erro', texto: erro }} />}
        <Link className="botao" to="/novidades">Ver todas as novidades</Link>
      </section>
    );
  }
  const mudancas = normalizarMudancas(v.mudancas);
  return (
    <article className="cartao novidade" aria-labelledby="titulo-versao">
      <div className="titulo-com-acao">
        <h2 id="titulo-versao">Versão {v.numero} — {v.titulo}</h2>
        <Link className="botao" to="/novidades">Todas as novidades</Link>
      </div>
      <p className="texto-suave texto-pequeno">{v.publicada_em ? `Publicada em ${formatarData(v.publicada_em)}` : 'Rascunho (não publicada)'}</p>
      <p className="texto-livre">{v.resumo}</p>
      {SECOES_MUDANCAS.filter((s) => mudancas[s.chave]?.length).map((s) => (
        <section key={s.chave} aria-labelledby={`sec-${s.chave}`} className={s.chave === 'atencao' ? 'novidade-atencao' : undefined}>
          <h3 id={`sec-${s.chave}`}>{s.titulo}</h3>
          <ul>
            {mudancas[s.chave]!.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ul>
        </section>
      ))}
      {entregas.length > 0 && (
        <section aria-labelledby="sec-entregas">
          <h3 id="sec-entregas">Pedidos da equipe atendidos nesta versão</h3>
          <ul>
            {entregas.map((m) => (
              <li key={m.id}>
                <Link to={`/melhorias/${m.numero}`}>#{m.numero} {m.titulo}</Link> <span className="texto-suave texto-pequeno">({ROTULO_AREA[m.area]})</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </article>
  );
}

/** #/novidades e #/novidades/:numero — notas de versão em linguagem do serviço (M-E6). */
export default function Novidades() {
  const { numero } = useParams();
  const [lista, setLista] = useState<Versao[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    if (numero) return;
    listarVersoes(true)
      .then(setLista)
      .catch((e) => {
        setLista([]);
        setErro(`Não foi possível carregar as novidades. ${mensagemErroMelhoria(e)}`);
      });
  }, [numero]);

  if (numero) return <DetalheVersao numero={numero} />;

  return (
    <section className="cartao" aria-labelledby="titulo-novidades">
      <h2 id="titulo-novidades">Novidades</h2>
      <p className="texto-suave texto-pequeno">O que mudou em cada versão do sistema.</p>
      {erro && <Mensagem msg={{ tipo: 'erro', texto: erro }} />}
      {lista === null && <Carregando texto="Carregando novidades…" />}
      {lista && lista.length === 0 && !erro && <p className="texto-suave">Nenhuma versão publicada ainda.</p>}
      {lista && lista.length > 0 && (
        <ul className="lista-novidades">
          {lista.map((v) => (
            <li key={v.id} className="melhoria-item">
              <Link to={`/novidades/${v.numero}`} className="melhoria-titulo">Versão {v.numero} — {v.titulo}</Link>
              <p className="texto-pequeno texto-suave">{v.publicada_em ? `Publicada em ${formatarData(v.publicada_em)}` : ''}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
