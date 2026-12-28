import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react';

/** Largura do contêiner (ResizeObserver); `padrao` em ambientes sem medição (testes, 1º render). */
export function useLargura<T extends HTMLElement>(padrao = 640): [RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [largura, setLargura] = useState(padrao);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const medir = () => {
      const w = Math.floor(el.getBoundingClientRect().width);
      if (w > 0) setLargura(w);
    };
    medir();
    if (typeof ResizeObserver === 'undefined') return;
    const obs = new ResizeObserver(medir);
    obs.observe(el);
    return () => obs.disconnect();
  }, []);
  return [ref, largura];
}

export interface LinhaDica {
  /** Chave visual da série: 'linha' (traço), 'tracejado' (referência), 'barra', 'marca' (meta) ou nenhuma. */
  chave?: 'linha' | 'tracejado' | 'barra' | 'marca' | 'outros';
  valor: string;
  rotulo: string;
}

export interface EstadoDica {
  x: number;
  y: number;
  titulo: string;
  linhas: LinhaDica[];
}

/** Dica flutuante (tooltip). Conteúdo sempre como texto (nunca HTML). Valores em destaque, rótulos depois. */
export function Dica({ dica, largura }: { dica: EstadoDica | null; largura: number }) {
  if (!dica) return null;
  const esquerda = dica.x > largura - 200;
  return (
    <div
      className={`grafico-dica${esquerda ? ' dica-esquerda' : ''}`}
      style={{ left: `${dica.x}px`, top: `${dica.y}px` }}
      aria-hidden="true"
    >
      <p className="dica-titulo">{dica.titulo}</p>
      {dica.linhas.map((l, i) => (
        <p key={i} className="dica-linha">
          {l.chave && <span className={`dica-chave chave-${l.chave}`} />}
          <strong>{l.valor}</strong> <span>{l.rotulo}</span>
        </p>
      ))}
    </div>
  );
}

export interface ItemLegenda {
  chave: 'linha' | 'tracejado' | 'barra' | 'marca' | 'outros';
  rotulo: string;
}

export function Legenda({ itens }: { itens: ItemLegenda[] }) {
  if (itens.length === 0) return null;
  return (
    <ul className="grafico-legenda">
      {itens.map((i) => (
        <li key={i.rotulo}>
          <span className={`legenda-chave chave-${i.chave}`} aria-hidden="true" />
          {i.rotulo}
        </li>
      ))}
    </ul>
  );
}

interface PropsCartao {
  titulo: string;
  subtitulo?: string;
  legenda?: ItemLegenda[];
  /** Tabela equivalente (acessível e para quem prefere ler os números). */
  tabela: ReactNode;
  vazio?: boolean;
  textoVazio?: string;
  children: ReactNode;
  className?: string;
}

/**
 * Moldura comum dos gráficos: título, subtítulo, legenda, área do gráfico e o botão
 * "Ver tabela", que alterna para a tabela equivalente (gêmea acessível do gráfico).
 */
export function CartaoGrafico({ titulo, subtitulo, legenda, tabela, vazio, textoVazio = 'Sem dados no período.', children, className = '' }: PropsCartao) {
  const [verTabela, setVerTabela] = useState(false);
  const id = useId();
  return (
    <figure className={`grafico-cartao ${className}`} aria-labelledby={`${id}-t`}>
      <div className="grafico-topo">
        <div>
          <figcaption id={`${id}-t`} className="grafico-titulo">{titulo}</figcaption>
          {subtitulo && <p className="grafico-subtitulo">{subtitulo}</p>}
        </div>
        {!vazio && (
          <button
            type="button"
            className="botao botao-pequeno grafico-alternar"
            aria-pressed={verTabela}
            aria-controls={`${id}-tab`}
            onClick={() => setVerTabela((v) => !v)}
          >
            {verTabela ? 'Ver gráfico' : 'Ver tabela'}
          </button>
        )}
      </div>
      {vazio ? (
        <p className="vazio">{textoVazio}</p>
      ) : (
        <>
          {!verTabela && legenda && <Legenda itens={legenda} />}
          <div className={verTabela ? 'grafico-oculto-tela' : 'grafico-corpo'}>{children}</div>
          <div id={`${id}-tab`} className={verTabela ? 'grafico-tabela' : 'grafico-tabela sr-only-tela'}>
            {tabela}
          </div>
        </>
      )}
    </figure>
  );
}
