import { useState, type KeyboardEvent } from 'react';
import { Dica, useLargura, type EstadoDica } from './base';
import { ORDEM_DIAS, NOME_DIA, NOME_DIA_CURTO, classeCalor, type MatrizHoraria } from '../../lib/gestao';

interface Props {
  matriz: MatrizHoraria;
  descricao: string;
}

const ROTULO = 40;
const ALTURA_CELULA = 26;
const VAO = 2;
const TOPO = 4;
const BASE = 20;

/** Faixa de valores de cada classe da escala (0 = nenhum; 1..5 = quintos do máximo). */
export function faixaCalor(classe: number, maximo: number): string {
  if (classe === 0) return '0';
  const ini = Math.floor(((classe - 1) / 5) * maximo) + 1;
  const fim = Math.floor((classe / 5) * maximo);
  return ini >= fim ? `${fim}` : `${ini}–${fim}`;
}

/**
 * Mapa de calor dia da semana × hora (sequencial, um só tom: mais = mais escuro no claro, mais claro no escuro).
 * Sem número em cada célula: valores na dica (passe o mouse ou use as setas) e na tabela equivalente.
 */
export default function MapaCalor({ matriz, descricao }: Props) {
  const [ref, largura] = useLargura<HTMLDivElement>();
  const [ativo, setAtivo] = useState<{ d: number; h: number } | null>(null);
  const w = Math.max(280, largura);
  const nHoras = matriz.horas.length;
  const larguraCelula = (w - ROTULO) / Math.max(1, nHoras);
  const altura = TOPO + 7 * ALTURA_CELULA + BASE;
  const cadaRotulo = larguraCelula < 22 ? 3 : larguraCelula < 34 ? 2 : 1;

  function dicaDe(d: number, h: number): EstadoDica {
    const linhaIdx = ORDEM_DIAS.indexOf(d);
    const colIdx = matriz.horas.indexOf(h);
    const v = matriz.valores[d][h];
    return {
      x: ROTULO + colIdx * larguraCelula + larguraCelula / 2,
      y: TOPO + linhaIdx * ALTURA_CELULA,
      titulo: `${NOME_DIA[d]}, ${String(h).padStart(2, '0')}h–${String(h + 1).padStart(2, '0')}h`,
      linhas: [{ valor: v.toLocaleString('pt-BR'), rotulo: v === 1 ? 'atendimento' : 'atendimentos' }],
    };
  }

  function aoTeclar(e: KeyboardEvent<SVGSVGElement>) {
    if (nHoras === 0) return;
    const atual = ativo ?? { d: ORDEM_DIAS[0], h: matriz.horas[0] };
    let li = ORDEM_DIAS.indexOf(atual.d);
    let ci = matriz.horas.indexOf(atual.h);
    const passo = ativo ? 1 : 0;
    if (e.key === 'ArrowRight') ci = Math.min(nHoras - 1, ci + passo);
    else if (e.key === 'ArrowLeft') ci = Math.max(0, ci - passo);
    else if (e.key === 'ArrowDown') li = Math.min(6, li + passo);
    else if (e.key === 'ArrowUp') li = Math.max(0, li - passo);
    else return;
    e.preventDefault();
    setAtivo({ d: ORDEM_DIAS[li], h: matriz.horas[ci] });
  }

  return (
    <div className="grafico-area" ref={ref}>
      <svg
        className="grafico-svg"
        viewBox={`0 0 ${w} ${altura}`}
        width="100%"
        role="img"
        aria-label={`${descricao} Use as setas para percorrer as células.`}
        tabIndex={0}
        onKeyDown={aoTeclar}
        onBlur={() => setAtivo(null)}
        onPointerLeave={() => setAtivo(null)}
      >
        <title>{descricao}</title>
        {ORDEM_DIAS.map((d, li) => (
          <g key={d}>
            <text className="g-eixo" x={ROTULO - 6} y={TOPO + li * ALTURA_CELULA + ALTURA_CELULA / 2} dy="0.32em" textAnchor="end">
              {NOME_DIA_CURTO[d]}
            </text>
            {matriz.horas.map((h, ci) => {
              const v = matriz.valores[d][h];
              const classe = classeCalor(v, matriz.maximo);
              const eAtivo = ativo?.d === d && ativo.h === h;
              return (
                <rect
                  key={h}
                  className={`g-calor calor-${classe}${eAtivo ? ' ativo' : ''}`}
                  x={ROTULO + ci * larguraCelula + VAO / 2}
                  y={TOPO + li * ALTURA_CELULA + VAO / 2}
                  width={Math.max(1, larguraCelula - VAO)}
                  height={ALTURA_CELULA - VAO}
                  rx={3}
                  onPointerEnter={() => setAtivo({ d, h })}
                />
              );
            })}
          </g>
        ))}
        {matriz.horas.map((h, ci) =>
          ci % cadaRotulo === 0 ? (
            <text key={h} className="g-eixo" x={ROTULO + ci * larguraCelula + larguraCelula / 2} y={altura - 6} textAnchor="middle">
              {`${h}h`}
            </text>
          ) : null,
        )}
      </svg>
      <Dica dica={ativo ? dicaDe(ativo.d, ativo.h) : null} largura={w} />
      <div className="escala-calor" aria-hidden="true">
        <span>Menos</span>
        {[0, 1, 2, 3, 4, 5].map((c) => (
          <span key={c} className="escala-item">
            <span className={`escala-amostra calor-${c}`} />
            <span className="escala-faixa">{faixaCalor(c, matriz.maximo)}</span>
          </span>
        ))}
        <span>Mais</span>
      </div>
    </div>
  );
}
