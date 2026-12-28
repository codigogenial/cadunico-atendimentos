/** Normaliza para busca: minúsculas e sem acentos. */
export function normalizar(texto: string): string {
  return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

/** Converte string vazia/espaços em null (para colunas opcionais). */
export function vazioParaNull(valor: string): string | null {
  const t = valor.trim();
  return t === '' ? null : t;
}
