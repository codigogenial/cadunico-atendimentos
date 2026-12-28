import { SeloStatus } from '../graficos/StatusMeta';
import {
  ROTULO_INDICADOR,
  alvoAjustado,
  alvoMesAjustado,
  formatarDecimal,
  formatarPercentual,
  formatarValorIndicador,
  inicioDoMes,
  metaDiariaAjustada,
  nomeMes,
  numero,
  rotuloAlvoMeta,
} from '../../lib/gestao';
import { hojeISO } from '../../lib/datas';
import type { MinhaMeta as Estado } from '../../hooks/useMinhaMeta';

/**
 * Cartão "Minha meta" (início), alimentado por public.desempenho_metas (v5).
 * Medidor: preenchimento = realizado ÷ meta ajustada do mês; marca tracejada = esperado até hoje.
 */
export default function MinhaMeta({ estado }: { estado: Estado }) {
  if (!estado.carregado || estado.linhas.length === 0) return null;
  const mes = inicioDoMes(hojeISO());
  const itens = [...estado.linhas].sort(
    (a, b) => a.indicador.localeCompare(b.indicador) || (a.tipo_id ?? 0) - (b.tipo_id ?? 0) || (a.grupo ?? '').localeCompare(b.grupo ?? ''),
  );
  const ausencias = itens.find((l) => l.ausencias_resumo)?.ausencias_resumo ?? null;
  return (
    <section className="cartao minha-meta" aria-labelledby="titulo-minha-meta">
      <h2 id="titulo-minha-meta">Minha meta — {nomeMes(mes)}</h2>
      <ul className="minha-meta-lista">
        {itens.map((l) => {
          const metaMes = alvoMesAjustado(l);
          const esperado = alvoAjustado(l);
          const realizado = numero(l.realizado);
          const projecao = l.projecao === null ? null : numero(l.projecao);
          const fracao = metaMes > 0 ? Math.min(1, realizado / metaMes) : 0;
          const marca = metaMes > 0 ? Math.min(1, esperado / metaMes) : 0;
          const nome = `${ROTULO_INDICADOR[l.indicador]} — ${rotuloAlvoMeta(l, estado.nomesTipos)}`;
          const fmt = (v: number) => formatarValorIndicador(l.indicador, v);
          const pct = l.percentual === null ? null : numero(l.percentual);
          return (
            <li key={l.meta_id} className="minha-meta-item">
              <div className="minha-meta-topo">
                <span className="minha-meta-nome">{nome}</span>
                <SeloStatus status={l.status} />
              </div>
              <div
                className="medidor"
                role="img"
                aria-label={`${nome}: ${fmt(realizado)} de ${fmt(metaMes)} no mês; esperado até hoje ${fmt(esperado)}.`}
              >
                <span className={`medidor-barra status-${l.status}`} style={{ width: `${fracao * 100}%` }} />
                <span className="medidor-esperado" style={{ left: `${marca * 100}%` }} />
              </div>
              <dl className="minha-meta-numeros">
                <div><dt>Realizado</dt><dd>{fmt(realizado)} de {fmt(metaMes)}</dd></div>
                <div><dt>Esperado até hoje</dt><dd>{fmt(esperado)} ({formatarPercentual(pct)})</dd></div>
                <div><dt>Meta por dia disponível</dt><dd>{fmt(Math.round(metaDiariaAjustada(l) * 10) / 10)}</dd></div>
                <div><dt>Dias disponíveis no mês</dt><dd>{formatarDecimal(numero(l.dias_disponiveis_mes))}</dd></div>
                {projecao !== null && <div><dt>Projeção do mês</dt><dd>{fmt(projecao)}</dd></div>}
              </dl>
            </li>
          );
        })}
      </ul>
      {ausencias && <p className="texto-pequeno">Ausências no mês: {ausencias}.</p>}
      <p className="texto-suave texto-pequeno">
        Meta do mês ajustada = alvo × dias disponíveis ÷ dias úteis do mês. Feriados e ausências registradas já são descontados.
      </p>
    </section>
  );
}
