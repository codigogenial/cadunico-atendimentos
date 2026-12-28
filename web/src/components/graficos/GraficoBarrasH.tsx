import { useState } from 'react';
import { Dica, useLargura, type EstadoDica } from './base';
import { caminhoBarraH, formatarEixo, marcasEixo } from './escala';

export interface ItemBarra {
  chave: string;
  rotulo: string;
  valor: number;
  /** Marcador da meta (bullet); null/undefined = sem meta. */
  meta?: number | null;
  /** Item de cauda ("Outros"): cinza de menor ênfase. */
  outros?: boolean;
}

interface Props {
  itens: ItemBarra[];
  nomeValor: string;
  nomeMeta?: string;
  descricao: string;
  formatar?: (v: number) => string;
}

const ALTURA_LINHA = 30;
const ESPESSURA = 16;
const TOPO = 6;
const BASE_EIXO = 22;

/**
 * Barras horizontais finas (16px, ponta arredondada de 4px, base reta) com valor na ponta
 * e, opcionalmente, o marcador da meta (traço vertical na cor do texto). Um único eixo X.
 */
export default function GraficoBarrasH({ itens, nomeValor, nomeMeta = 'Meta', descricao, formatar = (v) => formatarEixo(v) }: Props) {
  const [ref, largura] = useLargura<HTMLDivElement>();
  const [ativo, setAtivo] = useState<number | null>(null);
  const w = Math.max(280, largura);
  const larguraRotulo = Math.min(Math.round(w * 0.36), 220);
  const x0 = larguraRotulo + 8;
  const folgaValor = 52;
  const larguraPlot = Math.max(40, w - x0 - folgaValor);
  const maximo = Math.max(1, ...itens.map((i) => Math.max(i.valor, i.meta ?? 0)));
  const marcas = marcasEixo(maximo, w < 420 ? 3 : 4);
  const topoEscala = marcas[marcas.length - 1];
  const x = (v: number) => x0 + (v / topoEscala) * larguraPlot;
  const altura = TOPO + itens.length * ALTURA_LINHA + BASE_EIXO;
  const maxCaracteres = Math.max(8, Math.floor(larguraRotulo / 7));

  function dicaDe(idx: number): EstadoDica {
    const it = itens[idx];
    const linhas: EstadoDica['linhas'] = [{ chave: it.outros ? 'outros' : 'barra', valor: formatar(it.valor), rotulo: nomeValor }];
    if (it.meta !== undefined) linhas.push({ chave: 'marca', valor: it.meta === null ? 'Sem meta' : formatar(it.meta), rotulo: nomeMeta });
    return { x: Math.min(x(it.valor), w - 40), y: TOPO + idx * ALTURA_LINHA, titulo: it.rotulo, linhas };
  }

  return (
    <div className="grafico-area" ref={ref}>
      <svg className="grafico-svg" viewBox={`0 0 ${w} ${altura}`} width="100%" role="group" aria-label={descricao}>
        <title>{descricao}</title>
        {marcas.map((m) => (
          <g key={m}>
            <line className={m === 0 ? 'g-base' : 'g-grade'} x1={x(m)} x2={x(m)} y1={TOPO - 2} y2={altura - BASE_EIXO} />
            <text className="g-eixo" x={x(m)} y={altura - 6} textAnchor="middle">{formatarEixo(m)}</text>
          </g>
        ))}
        {itens.map((it, idx) => {
          const yLinha = TOPO + idx * ALTURA_LINHA;
          const yBarra = yLinha + (ALTURA_LINHA - ESPESSURA) / 2;
          const rotulo = it.rotulo.length > maxCaracteres ? `${it.rotulo.slice(0, maxCaracteres - 1)}…` : it.rotulo;
          const fimBarra = x(it.valor);
          const fimTexto = Math.max(fimBarra, it.meta ? x(it.meta) + 2 : 0);
          return (
            <g
              key={it.chave}
              className={`g-barra-grupo${ativo === idx ? ' ativo' : ''}`}
              tabIndex={0}
              role="img"
              aria-label={`${it.rotulo}: ${formatar(it.valor)} ${nomeValor.toLowerCase()}${it.meta !== undefined ? `, ${nomeMeta.toLowerCase()} ${it.meta === null ? 'não definida' : formatar(it.meta)}` : ''}`}
              onPointerEnter={() => setAtivo(idx)}
              onPointerLeave={() => setAtivo(null)}
              onFocus={() => setAtivo(idx)}
              onBlur={() => setAtivo(null)}
            >
              <rect className="g-alvo" x={0} y={yLinha} width={w} height={ALTURA_LINHA} />
              <text className="g-rotulo" x={larguraRotulo} y={yLinha + ALTURA_LINHA / 2} dy="0.32em" textAnchor="end">
                {rotulo}
              </text>
              <path className={it.outros ? 'g-barra g-barra-outros' : 'g-barra'} d={caminhoBarraH(x0, yBarra, fimBarra - x0, ESPESSURA)} />
              {it.meta !== undefined && it.meta !== null && it.meta > 0 && (
                <line className="g-marca-meta" x1={x(it.meta)} x2={x(it.meta)} y1={yBarra - 4} y2={yBarra + ESPESSURA + 4} />
              )}
              <text className="g-valor" x={fimTexto + 6} y={yLinha + ALTURA_LINHA / 2} dy="0.32em">
                {formatar(it.valor)}
              </text>
            </g>
          );
        })}
      </svg>
      <Dica dica={ativo !== null && itens[ativo] ? dicaDe(ativo) : null} largura={w} />
    </div>
  );
}
