export interface ColunaCSV {
  chave: string;
  titulo: string;
}

export const SEPARADOR_CSV = ';';
export const BOM = '\uFEFF';

// Caracteres que fazem Excel/LibreOffice interpretar a célula como fórmula (CSV/formula injection).
const INICIO_PERIGOSO = /^[=+\-@\t\r]/;

function paraTexto(valor: unknown): string {
  if (valor === null || valor === undefined) return '';
  if (Array.isArray(valor)) return valor.map(paraTexto).join(', ');
  if (valor instanceof Date) return valor.toISOString();
  if (typeof valor === 'object') return JSON.stringify(valor);
  return String(valor);
}

/** Converte um valor em célula CSV segura (neutraliza fórmula e aplica aspas quando preciso). */
export function celulaCSV(valor: unknown): string {
  let texto = paraTexto(valor);
  // Só números/booleanos ficam como estão (ex.: -5). Strings, listas (ex.: marcadores ['=CMD']) e objetos
  // viram texto livre e podem começar com = + - @: neutralizados.
  const numerico = typeof valor === 'number' || typeof valor === 'bigint' || typeof valor === 'boolean';
  if (!numerico && INICIO_PERIGOSO.test(texto)) {
    texto = "'" + texto;
  }
  if (/[";\r\n]/.test(texto) || texto.includes(SEPARADOR_CSV) || /^\s|\s$/.test(texto)) {
    texto = '"' + texto.replace(/"/g, '""') + '"';
  }
  return texto;
}

/**
 * Gera CSV para Excel pt-BR: começa com BOM UTF-8, separador ';', linhas terminadas em CRLF.
 * Valores de texto iniciados por = + - @ TAB ou CR recebem prefixo ' (anti injeção de fórmula).
 */
export function gerarCSV(
  linhas: Record<string, unknown>[],
  colunas: { chave: string; titulo: string }[],
): string {
  const cabecalho = colunas.map((c) => celulaCSV(c.titulo)).join(SEPARADOR_CSV);
  const corpo = linhas.map((linha) =>
    colunas.map((c) => celulaCSV(linha[c.chave])).join(SEPARADOR_CSV),
  );
  return BOM + [cabecalho, ...corpo].join('\r\n') + '\r\n';
}

/** Dispara o download do CSV no navegador. */
export function baixarCSV(nomeArquivo: string, conteudo: string): void {
  const blob = new Blob([conteudo], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nomeArquivo;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
