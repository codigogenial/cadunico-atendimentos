import { SeloStatus } from '../graficos/StatusMeta';
import { ROTULO_INDICADOR, formatarPercentual, formatarValorIndicador, inicioDoMes, metaProporcional, nomeMes, numero } from '../../lib/gestao';
import { hojeISO } from '../../lib/datas';
import type { MinhaMeta as Estado } from '../../hooks/useMinhaMeta';

/**
 * Cartão "Minha meta" (início): progresso do mês por indicador, esperado até hoje e meta diária.
 * Medidor: preenchimento = realizado ÷ alvo do mês; marca tracejada = quanto era esperado até hoje.
 */
export default function MinhaMeta({ estado }: { estado: Estado }) {
  if (!estado.carregado || estado.progresso.length === 0) return null;
  const hoje = hojeISO();
  const mes = inicioDoMes(hoje);
  const itens = [...estado.progresso].sort((a, b) => (a.tipo_id ?? 0) - (b.tipo_id ?? 0) || a.indicador.localeCompare(b.indicador));
  return (
    <section className="cartao minha-meta" aria-labelledby="titulo-minha-meta">
      <h2 id="titulo-minha-meta">Minha meta — {nomeMes(mes)}</h2>
      <ul className="minha-meta-lista">
        {itens.map((p) => {
          const meta = p.metas[p.metas.length - 1];
          const alvo = numero(meta.alvo);
          const esperado = metaProporcional(alvo, mes, mes, hoje);
          const fracao = alvo > 0 ? Math.min(1, p.realizado / alvo) : 0;
          const marca = alvo > 0 ? Math.min(1, esperado / alvo) : 0;
          const nome = `${ROTULO_INDICADOR[p.indicador]}${p.tipo_id === null ? '' : ` — ${estado.nomesTipos.get(Number(p.tipo_id)) ?? `tipo ${p.tipo_id}`}`}`;
          const fmt = (v: number) => formatarValorIndicador(p.indicador, v);
          return (
            <li key={`${p.indicador}|${p.tipo_id ?? 0}`} className="minha-meta-item">
              <div className="minha-meta-topo">
                <span className="minha-meta-nome">{nome}</span>
                <SeloStatus status={p.status} />
              </div>
              <div
                className="medidor"
                role="img"
                aria-label={`${nome}: ${fmt(p.realizado)} de ${fmt(alvo)} no mês (${formatarPercentual(alvo ? (p.realizado / alvo) * 100 : null)}); esperado até hoje ${fmt(esperado)}.`}
              >
                <span className={`medidor-barra status-${p.status}`} style={{ width: `${fracao * 100}%` }} />
                <span className="medidor-esperado" style={{ left: `${marca * 100}%` }} />
              </div>
              <dl className="minha-meta-numeros">
                <div><dt>Realizado</dt><dd>{fmt(p.realizado)} de {fmt(alvo)}</dd></div>
                <div><dt>Esperado até hoje</dt><dd>{fmt(esperado)} ({formatarPercentual(p.pct)})</dd></div>
                <div><dt>Meta diária</dt><dd>{fmt(p.diaria)}</dd></div>
                {p.projecaoPct !== null && <div><dt>Projeção do mês</dt><dd>{formatarPercentual(p.projecaoPct)}</dd></div>}
              </dl>
            </li>
          );
        })}
      </ul>
      <p className="texto-suave texto-pequeno">Meta diária = alvo ÷ dias úteis (seg–sex) do mês. Feriados e ausências ainda não são descontados.</p>
    </section>
  );
}
