import { useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Dica, useLargura, type EstadoDica } from './base';
import { formatarEixo, indicesRotulos, marcasEixo } from './escala';

export interface PontoLinha {
  /** Rótulo curto do eixo X (ex.: "28/12"). */
  rotulo: string;
  /** Título completo da dica (ex.: "segunda-feira, 28/12/2026"). */
  titulo: string;
  valor: number;
  /** Valor da linha de referência (meta) neste ponto; null = sem referência. */
  referencia: number | null;
  /** v5: faixa de fundo neutra (ex.: feriado). Anotação, não é série. */
  faixa?: boolean;
  /** v5: nota extra da dica (ex.: "Feriado: Natal" ou "2 servidor(es) ausente(s)"). */
  nota?: string | null;
}

interface Props {
  pontos: PontoLinha[];
  nomeSerie: string;
  nomeReferencia: string;
  /** Resumo para leitores de tela (o gráfico é role="img"). */
  descricao: string;
  formatar?: (v: number) => string;
  altura?: number;
}

const MARGEM = { topo: 16, direita: 16, base: 28, esquerda: 44 };

/**
 * Linha (2px) de uma série ao longo do tempo + linha de referência tracejada (meta), num ÚNICO eixo Y.
 * Crosshair: a linha vertical acompanha o ponteiro e encaixa no dia mais próximo; setas ← → fazem o mesmo pelo teclado.
 */
export default function GraficoLinha({ pontos, nomeSerie, nomeReferencia, descricao, formatar = (v) => formatarEixo(v), altura = 240 }: Props) {
  const [ref, largura] = useLargura<HTMLDivElement>();
  const [ativo, setAtivo] = useState<number | null>(null);

  const w = Math.max(280, largura);
  const larguraPlot = w - MARGEM.esquerda - MARGEM.direita;
  const alturaPlot = altura - MARGEM.topo - MARGEM.base;
  const maximo = Math.max(1, ...pontos.map((p) => p.valor), ...pontos.map((p) => p.referencia ?? 0));
  const marcas = marcasEixo(maximo);
  const topoEscala = marcas[marcas.length - 1];
  const n = pontos.length;
  const x = (i: number) => MARGEM.esquerda + (n <= 1 ? larguraPlot / 2 : (i * larguraPlot) / (n - 1));
  const y = (v: number) => MARGEM.topo + alturaPlot - (v / topoEscala) * alturaPlot;
  const passo = n <= 1 ? larguraPlot : larguraPlot / (n - 1);

  const linha = pontos.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.valor).toFixed(1)}`).join('');
  const area = n > 1 ? `${linha}L${x(n - 1).toFixed(1)},${y(0)}L${x(0).toFixed(1)},${y(0)}Z` : '';

  // Referência: trechos contínuos de dias com meta (fins de semana ficam sem meta).
  const trechos: string[] = [];
  let i = 0;
  while (i < n) {
    if (pontos[i].referencia === null) {
      i++;
      continue;
    }
    let j = i;
    let d = `M${(x(i) - (n > 1 ? passo / 2 : 0)).toFixed(1)},${y(pontos[i].referencia!).toFixed(1)}`;
    while (j < n && pontos[j].referencia !== null) {
      const meio = j + 1 < n ? x(j) + passo / 2 : x(j);
      d += `H${meio.toFixed(1)}`;
      if (j + 1 < n && pontos[j + 1].referencia !== null && pontos[j + 1].referencia !== pontos[j].referencia) {
        d += `V${y(pontos[j + 1].referencia!).toFixed(1)}`;
      }
      j++;
    }
    trechos.push(d);
    i = j;
  }
  const ultimaRef = [...pontos].reverse().find((p) => p.referencia !== null)?.referencia ?? null;
  const rotulosX = indicesRotulos(n, Math.max(2, Math.floor(larguraPlot / 70)));

  function dicaDe(idx: number): EstadoDica {
    const p = pontos[idx];
    const linhas: EstadoDica['linhas'] = [{ chave: 'linha', valor: formatar(p.valor), rotulo: nomeSerie }];
    if (p.referencia !== null) linhas.push({ chave: 'tracejado', valor: formatar(p.referencia), rotulo: nomeReferencia });
    if (p.nota) linhas.push({ valor: p.nota, rotulo: '' });
    return { x: x(idx), y: Math.min(y(p.valor), y(p.referencia ?? p.valor)) - 8, titulo: p.titulo, linhas };
  }

  function aoMover(e: PointerEvent<SVGRectElement>) {
    const svg = e.currentTarget.ownerSVGElement;
    if (!svg || n === 0) return;
    const r = svg.getBoundingClientRect();
    const escala = r.width ? w / r.width : 1;
    const px = (e.clientX - r.left) * escala;
    const idx = n <= 1 ? 0 : Math.round(((px - MARGEM.esquerda) / larguraPlot) * (n - 1));
    setAtivo(Math.max(0, Math.min(n - 1, idx)));
  }

  function aoTeclar(e: KeyboardEvent<SVGSVGElement>) {
    if (n === 0) return;
    const mapa: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, Home: -n, End: n };
    if (!(e.key in mapa)) return;
    e.preventDefault();
    setAtivo((a) => Math.max(0, Math.min(n - 1, (a ?? (mapa[e.key] > 0 ? -1 : n)) + mapa[e.key])));
  }

  const dica = ativo !== null && pontos[ativo] ? dicaDe(ativo) : null;

  return (
    <div className="grafico-area" ref={ref}>
      <svg
        className="grafico-svg"
        viewBox={`0 0 ${w} ${altura}`}
        width="100%"
        role="img"
        aria-label={descricao}
        tabIndex={0}
        onKeyDown={aoTeclar}
        onBlur={() => setAtivo(null)}
      >
        <title>{descricao}</title>
        {marcas.map((m) => (
          <g key={m}>
            <line className={m === 0 ? 'g-base' : 'g-grade'} x1={MARGEM.esquerda} x2={w - MARGEM.direita} y1={y(m)} y2={y(m)} />
            <text className="g-eixo" x={MARGEM.esquerda - 6} y={y(m)} dy="0.32em" textAnchor="end">{formatarEixo(m)}</text>
          </g>
        ))}
        {rotulosX.map((idx) => (
          <text key={idx} className="g-eixo" x={x(idx)} y={altura - 8} textAnchor={idx === 0 && n > 1 ? 'start' : idx === n - 1 && n > 1 ? 'end' : 'middle'}>
            {pontos[idx].rotulo}
          </text>
        ))}
        {pontos.map((p, k) =>
          p.faixa ? (
            <rect key={`f${k}`} className="g-faixa" x={x(k) - passo / 2} y={MARGEM.topo} width={Math.max(2, passo)} height={alturaPlot} />
          ) : null,
        )}
        {area && <path className="g-area" d={area} />}
        {trechos.map((d, k) => <path key={k} className="g-referencia" d={d} />)}
        {n > 1 ? <path className="g-linha" d={linha} /> : n === 1 && <circle className="g-ponto" cx={x(0)} cy={y(pontos[0].valor)} r={4} />}
        {ultimaRef !== null && (
          <text className="g-rotulo-ref" x={w - MARGEM.direita} y={y(ultimaRef) - 6} textAnchor="end">
            {nomeReferencia}: {formatar(ultimaRef)}
          </text>
        )}
        {ativo !== null && pontos[ativo] && (
          <g className="g-mira" aria-hidden="true">
            <line x1={x(ativo)} x2={x(ativo)} y1={MARGEM.topo} y2={MARGEM.topo + alturaPlot} />
            <circle className="g-ponto" cx={x(ativo)} cy={y(pontos[ativo].valor)} r={4} />
          </g>
        )}
        <rect
          className="g-alvo"
          x={MARGEM.esquerda - passo / 2}
          y={0}
          width={larguraPlot + passo}
          height={altura - MARGEM.base}
          onPointerMove={aoMover}
          onPointerLeave={() => setAtivo(null)}
        />
      </svg>
      <Dica dica={dica} largura={w} />
    </div>
  );
}
