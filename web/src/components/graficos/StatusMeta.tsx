import { ROTULO_STATUS, formatarPercentual, type StatusMeta as Status } from '../../lib/gestao';
import { Dica, useLargura, type EstadoDica } from './base';
import { useState, type ReactNode } from 'react';

/** Ícone do status (forma diferente para cada estado: a cor nunca carrega o significado sozinha). */
function IconeStatus({ status }: { status: Status }) {
  const comum = { viewBox: '0 0 16 16', width: 16, height: 16, 'aria-hidden': true, focusable: false } as const;
  switch (status) {
    case 'atingida':
      return (
        <svg {...comum} className="status-icone">
          <circle cx="8" cy="8" r="7" className="status-fundo" />
          <path d="M4.5 8.2l2.2 2.2 4.8-4.8" className="status-traco" />
        </svg>
      );
    case 'no_ritmo':
      return (
        <svg {...comum} className="status-icone">
          <circle cx="8" cy="8" r="7" className="status-fundo" />
          <path d="M4.2 8h6.6M8.2 5.2L11 8l-2.8 2.8" className="status-traco" />
        </svg>
      );
    case 'sem_dias':
      return (
        <svg {...comum} className="status-icone">
          <rect x="1.75" y="2.75" width="12.5" height="11.5" rx="2" className="status-fundo-vazio" />
          <path d="M4.5 6.5h7M5.5 11.5l5-3" className="status-traco-neutro" />
        </svg>
      );
    case 'em_risco':
      return (
        <svg {...comum} className="status-icone">
          <path d="M8 1l7 7-7 7-7-7z" className="status-fundo" />
          <path d="M8 4.6v4M8 10.9v.2" className="status-traco status-traco-escuro" />
        </svg>
      );
    case 'atencao':
      return (
        <svg {...comum} className="status-icone">
          <path d="M8 1.5L15 14H1z" className="status-fundo" />
          <path d="M8 6v3.6M8 11.6v.2" className="status-traco status-traco-escuro" />
        </svg>
      );
    case 'abaixo':
      return (
        <svg {...comum} className="status-icone">
          <rect x="1" y="1" width="14" height="14" rx="3" className="status-fundo" />
          <path d="M8 4.2v6.6M5 8l3 3 3-3" className="status-traco" />
        </svg>
      );
    default:
      return (
        <svg {...comum} className="status-icone">
          <circle cx="8" cy="8" r="6.5" className="status-fundo-vazio" />
          <path d="M5 8h6" className="status-traco-neutro" />
        </svg>
      );
  }
}

/**
 * Selo de status: ícone + texto. Mês corrente: atingida, no ritmo ou em risco (projeção < 90% da meta ajustada);
 * meses fechados: ≥100% atingida, 80–99% atenção, <80% abaixo; sem dias disponíveis; sem meta.
 */
export function SeloStatus({ status }: { status: Status }) {
  return (
    <span className={`selo-status status-${status}`}>
      <IconeStatus status={status} />
      <span>{ROTULO_STATUS[status]}</span>
    </span>
  );
}

export interface ItemPercentual {
  chave: string;
  rotulo: string;
  pct: number | null;
  status: Status;
  /** Texto extra para a dica, ex.: "45 de 60". */
  detalhe?: string;
  avatar?: ReactNode;
}

/**
 * Lista de medidores: nome, barra de % da meta (preenchimento na cor do status, trilha neutra),
 * percentual e selo de status com ícone + texto. Escala até 100% ou até o maior valor (máx. 200%),
 * com a marca de 100% tracejada.
 */
export function ListaPercentual({ itens, descricao }: { itens: ItemPercentual[]; descricao: string }) {
  const [ref, largura] = useLargura<HTMLDivElement>();
  const [dica, setDica] = useState<EstadoDica | null>(null);
  const maximo = Math.min(200, Math.max(100, ...itens.map((i) => i.pct ?? 0)));
  const pos100 = (100 / maximo) * 100;
  return (
    <div className="grafico-area" ref={ref}>
      <ul className="lista-percentual" aria-label={descricao}>
        {itens.map((i, idx) => {
          const largura = i.pct === null ? 0 : Math.min(100, (i.pct / maximo) * 100);
          const texto = `${i.rotulo}: ${i.pct === null ? 'sem meta' : `${formatarPercentual(i.pct)} da meta`}${i.detalhe ? ` (${i.detalhe})` : ''}, ${ROTULO_STATUS[i.status]}`;
          const abrir = (el: HTMLElement) => {
            const caixa = ref.current?.getBoundingClientRect();
            const r = el.getBoundingClientRect();
            setDica({
              x: caixa ? r.left - caixa.left + r.width * (largura / 100) : 0,
              y: caixa ? r.top - caixa.top : idx * 40,
              titulo: i.rotulo,
              linhas: [
                { valor: formatarPercentual(i.pct), rotulo: 'da meta' },
                ...(i.detalhe ? [{ valor: i.detalhe, rotulo: '' }] : []),
                { valor: ROTULO_STATUS[i.status], rotulo: '' },
              ],
            });
          };
          return (
            <li key={i.chave} className="percentual-item">
              <span className="percentual-nome">
                {i.avatar}
                <span className="percentual-texto">{i.rotulo}</span>
              </span>
              <span
                className="percentual-trilha"
                tabIndex={0}
                role="img"
                aria-label={texto}
                onPointerEnter={(e) => abrir(e.currentTarget)}
                onPointerLeave={() => setDica(null)}
                onFocus={(e) => abrir(e.currentTarget)}
                onBlur={() => setDica(null)}
              >
                <span className={`percentual-barra status-${i.status}`} style={{ width: `${largura}%` }} />
                <span className="percentual-100" style={{ left: `${pos100}%` }} />
              </span>
              <span className="percentual-valor">{formatarPercentual(i.pct)}</span>
              <SeloStatus status={i.status} />
            </li>
          );
        })}
      </ul>
      <Dica dica={dica} largura={largura} />
    </div>
  );
}

/** Cartão de indicador (stat tile): rótulo, valor e detalhe opcional. */
export function CartaoIndicador({ rotulo, valor, detalhe, status }: { rotulo: string; valor: string; detalhe?: string; status?: Status }) {
  return (
    <div className="indicador">
      <span className="indicador-rotulo">{rotulo}</span>
      <span className="indicador-valor">{valor}</span>
      {status && <SeloStatus status={status} />}
      {detalhe && <span className="indicador-detalhe">{detalhe}</span>}
    </div>
  );
}
