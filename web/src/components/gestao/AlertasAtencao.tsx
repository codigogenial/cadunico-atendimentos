import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ROTULO_ALERTA, ordenarAlertas, textoAlerta } from '../../lib/gestao';
import type { AlertaGestao, TipoAlerta } from '../../lib/types';

interface Props {
  alertas: AlertaGestao[] | null;
  carregando: boolean;
  erro: string | null;
  /** Admin pode filtrar por CRAS na página (a lista veio uma vez, de todos os CRAS). */
  crasFiltro: string | null;
  admin: boolean;
  /** Filtra a página pelo servidor (link para o detalhe). */
  onVerFuncionario: (id: string) => void;
  /** Abre a aba Metas (alerta "sem meta"). */
  onIrMetas: () => void;
}

const LIMITE = 8;

/** Ícone por tipo de alerta (forma diferente para cada um; o texto sempre acompanha). */
function IconeAlerta({ tipo }: { tipo: TipoAlerta }) {
  const comum = { viewBox: '0 0 16 16', width: 18, height: 18, 'aria-hidden': true, focusable: false, className: `alerta-icone alerta-${tipo}` } as const;
  switch (tipo) {
    case 'meta_em_risco':
      return (
        <svg {...comum}>
          <path d="M8 1l7 7-7 7-7-7z" className="alerta-fundo" />
          <path d="M8 4.6v4M8 10.9v.2" className="alerta-traco" />
        </svg>
      );
    case 'dias_sem_registro':
      return (
        <svg {...comum}>
          <rect x="1.5" y="2.5" width="13" height="12" rx="2" className="alerta-contorno" />
          <path d="M1.5 6h13M5.5 9.5l5 3M10.5 9.5l-5 3" className="alerta-contorno" />
        </svg>
      );
    case 'queda_producao':
      return (
        <svg {...comum}>
          <path d="M1.5 4l4.5 5 3-3 5.5 6" className="alerta-contorno" />
          <path d="M10.5 12h4v-4" className="alerta-contorno" />
        </svg>
      );
    case 'correcoes_paradas':
      return (
        <svg {...comum}>
          <circle cx="8" cy="8" r="6.5" className="alerta-contorno" />
          <path d="M8 4.5V8l2.5 1.5" className="alerta-contorno" />
        </svg>
      );
    default:
      return (
        <svg {...comum}>
          <circle cx="8" cy="8" r="6.5" className="alerta-contorno" />
          <path d="M5 8h6" className="alerta-contorno" />
        </svg>
      );
  }
}

/** Bloco "Precisa de atenção" (G-E5): alertas prontos do servidor, ícone + texto, ação para o detalhe. */
export default function AlertasAtencao({ alertas, carregando, erro, crasFiltro, admin, onVerFuncionario, onIrMetas }: Props) {
  const [todos, setTodos] = useState(false);
  const lista = ordenarAlertas((alertas ?? []).filter((a) => !crasFiltro || !a.cras_id || a.cras_id === crasFiltro));
  const visiveis = todos ? lista : lista.slice(0, LIMITE);

  return (
    <section className="alertas" aria-labelledby="titulo-alertas">
      <h3 id="titulo-alertas">Precisa de atenção</h3>
      {carregando && alertas === null ? (
        <p className="texto-suave">Verificando alertas…</p>
      ) : erro ? (
        <p className="texto-suave">{erro}</p>
      ) : lista.length === 0 ? (
        <p className="alertas-vazio">Nada exige atenção agora.</p>
      ) : (
        <>
          <ul className="alertas-lista">
            {visiveis.map((a, i) => {
              const { titulo, texto } = textoAlerta(a);
              return (
                <li key={`${a.tipo}|${a.funcionario_id ?? ''}|${a.cras_id ?? ''}|${i}`} className={`alerta-item alerta-item-${a.tipo}`}>
                  <IconeAlerta tipo={a.tipo} />
                  <div className="alerta-textos">
                    <span className="alerta-tipo">{ROTULO_ALERTA[a.tipo]}</span>
                    <strong className="alerta-titulo">{titulo}</strong>
                    {texto && <span className="alerta-texto">{texto}</span>}
                  </div>
                  <div className="alerta-acao">
                    {a.tipo === 'sem_meta' ? (
                      <button type="button" className="botao botao-pequeno" onClick={onIrMetas}>Definir meta</button>
                    ) : a.tipo === 'correcoes_paradas' ? (
                      admin ? <Link className="botao botao-pequeno" to="/correcoes">Ver correções</Link> : null
                    ) : a.funcionario_id ? (
                      <button
                        type="button"
                        className="botao botao-pequeno"
                        aria-label={`Ver detalhe de ${a.funcionario_nome ?? 'servidor'}`}
                        onClick={() => onVerFuncionario(a.funcionario_id as string)}
                      >
                        Ver detalhe
                      </button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
          {lista.length > LIMITE && (
            <button type="button" className="botao-link" aria-expanded={todos} onClick={() => setTodos((v) => !v)}>
              {todos ? 'Mostrar menos' : `Mostrar todos os ${lista.length} alertas`}
            </button>
          )}
        </>
      )}
    </section>
  );
}
