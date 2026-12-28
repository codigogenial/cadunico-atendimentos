export type Tema = 'claro' | 'escuro';

export const CHAVE_TEMA = 'apontamento:tema';
const COR_BARRA: Record<Tema, string> = { claro: '#1d4ed8', escuro: '#0b1430' };

/** Tema escolhido explicitamente pelo usuário (ou null = seguir o sistema). */
export function temaSalvo(): Tema | null {
  try {
    const v = window.localStorage.getItem(CHAVE_TEMA);
    return v === 'claro' || v === 'escuro' ? v : null;
  } catch {
    return null;
  }
}

export function temaDoSistema(): Tema {
  try {
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'escuro' : 'claro';
  } catch {
    return 'claro';
  }
}

export function temaInicial(): Tema {
  return temaSalvo() ?? temaDoSistema();
}

export function temaAtual(): Tema {
  return document.documentElement.dataset.tema === 'escuro' ? 'escuro' : 'claro';
}

/** Aplica o tema no <html> (data-tema + color-scheme dos controles nativos) e na barra do navegador. */
export function aplicarTema(tema: Tema): void {
  const raiz = document.documentElement;
  raiz.dataset.tema = tema;
  raiz.style.colorScheme = tema === 'escuro' ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', COR_BARRA[tema]);
}

export function salvarTema(tema: Tema): void {
  try {
    window.localStorage.setItem(CHAVE_TEMA, tema);
  } catch {
    /* sem armazenamento: vale só nesta sessão */
  }
}
