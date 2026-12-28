/** Limite aceito pelo servidor para duracao_segundos (12 horas). */
export const DURACAO_MAXIMA_SEGUNDOS = 43200;

function doisDigitos(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Segundos → 'hh:mm:ss' (horas podem passar de 99). Valores vazios/inválidos → ''.
 * Negativos viram 0; frações são truncadas.
 */
export function formatarDuracao(segundos: number | string | null | undefined): string {
  if (segundos === null || segundos === undefined || segundos === '') return '';
  const n = Number(segundos);
  if (!Number.isFinite(n)) return '';
  const total = Math.max(0, Math.floor(n));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${doisDigitos(h)}:${doisDigitos(m)}:${doisDigitos(s)}`;
}

/** Texto para leitores de tela, ex.: "1 hora, 5 minutos e 3 segundos". */
export function duracaoPorExtenso(segundos: number): string {
  const total = Math.max(0, Math.floor(Number(segundos) || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const partes: string[] = [];
  if (h) partes.push(`${h} ${h === 1 ? 'hora' : 'horas'}`);
  if (m) partes.push(`${m} ${m === 1 ? 'minuto' : 'minutos'}`);
  if (s || partes.length === 0) partes.push(`${s} ${s === 1 ? 'segundo' : 'segundos'}`);
  return partes.length > 1 ? `${partes.slice(0, -1).join(', ')} e ${partes[partes.length - 1]}` : partes[0];
}
