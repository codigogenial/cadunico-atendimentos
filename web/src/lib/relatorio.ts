import type { LinhaRelatorio } from './types';

export interface Agregado {
  chave: string;
  rotulo: string;
  grupo?: string;
  total: number;
  /** Soma de tempo_total_segundos das linhas do RPC (atendimento com N tipos conta N vezes). */
  tempo: number;
}

/** Soma os totais do RPC agrupando por uma chave. Ordena do maior para o menor. */
export function agregar(
  linhas: LinhaRelatorio[],
  chave: (l: LinhaRelatorio) => string,
  rotulo: (l: LinhaRelatorio) => string,
  grupo?: (l: LinhaRelatorio) => string,
): Agregado[] {
  const mapa = new Map<string, Agregado>();
  for (const l of linhas) {
    const k = chave(l);
    const atual = mapa.get(k) ?? { chave: k, rotulo: rotulo(l), grupo: grupo?.(l), total: 0, tempo: 0 };
    atual.total += Number(l.total) || 0;
    atual.tempo += Number(l.tempo_total_segundos) || 0;
    mapa.set(k, atual);
  }
  return [...mapa.values()].sort((a, b) => b.total - a.total || a.rotulo.localeCompare(b.rotulo, 'pt-BR'));
}

export function somaTotal(linhas: LinhaRelatorio[]): number {
  return linhas.reduce((s, l) => s + (Number(l.total) || 0), 0);
}

export interface ResumoTempo {
  /** Soma das durações, contando cada atendimento UMA vez. */
  totalSegundos: number;
  /** Atendimentos com duração registrada (os antigos, da v1, ficam sem). */
  comTempo: number;
  /** Média por atendimento com tempo registrado (segundos, arredondada); 0 se nenhum. */
  mediaSegundos: number;
}

/** Tempo total e médio calculados POR ATENDIMENTO (não soma tipos). */
export function resumoTempo(atendimentos: { duracao_segundos?: number | null }[]): ResumoTempo {
  let totalSegundos = 0;
  let comTempo = 0;
  for (const a of atendimentos) {
    const d = Number(a.duracao_segundos);
    if (a.duracao_segundos === null || a.duracao_segundos === undefined || !Number.isFinite(d) || d < 0) continue;
    totalSegundos += d;
    comTempo += 1;
  }
  return { totalSegundos, comTempo, mediaSegundos: comTempo ? Math.round(totalSegundos / comTempo) : 0 };
}

/** Tempo por chave (ex.: funcionário), somando cada atendimento uma única vez. */
export function tempoPorChave<T extends { duracao_segundos?: number | null }>(
  atendimentos: T[],
  chave: (a: T) => string,
): Map<string, ResumoTempo> {
  const grupos = new Map<string, T[]>();
  for (const a of atendimentos) {
    const k = chave(a);
    const lista = grupos.get(k) ?? [];
    lista.push(a);
    grupos.set(k, lista);
  }
  return new Map([...grupos.entries()].map(([k, lista]) => [k, resumoTempo(lista)]));
}
