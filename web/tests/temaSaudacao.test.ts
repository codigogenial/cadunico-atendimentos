// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CHAVE_TEMA, aplicarTema, salvarTema, temaInicial, temaSalvo } from '../src/lib/tema';
import { iniciais, primeiroNome, saudacao } from '../src/lib/saudacao';

function simularSistema(escuro: boolean) {
  window.matchMedia = ((q: string) => ({
    matches: escuro && q.includes('dark'),
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}

describe('tema claro/escuro', () => {
  const original = window.matchMedia;
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    window.matchMedia = original;
  });

  it('sem escolha salva segue prefers-color-scheme', () => {
    simularSistema(true);
    expect(temaSalvo()).toBeNull();
    expect(temaInicial()).toBe('escuro');
    simularSistema(false);
    expect(temaInicial()).toBe('claro');
  });

  it('escolha salva tem prioridade sobre o sistema e persiste', () => {
    simularSistema(true);
    salvarTema('claro');
    expect(localStorage.getItem(CHAVE_TEMA)).toBe('claro');
    expect(temaInicial()).toBe('claro');
  });

  it('valor estranho no localStorage é ignorado', () => {
    simularSistema(false);
    localStorage.setItem(CHAVE_TEMA, 'roxo');
    expect(temaSalvo()).toBeNull();
    expect(temaInicial()).toBe('claro');
  });

  it('aplicarTema marca data-tema e color-scheme no <html>', () => {
    aplicarTema('escuro');
    expect(document.documentElement.dataset.tema).toBe('escuro');
    expect(document.documentElement.style.colorScheme).toBe('dark');
    aplicarTema('claro');
    expect(document.documentElement.style.colorScheme).toBe('light');
  });
});

describe('saudação por horário', () => {
  const as = (h: number, m = 0) => new Date(2026, 11, 28, h, m);
  it('bom dia até 11h59, boa tarde até 17h59, boa noite depois (e de madrugada)', () => {
    expect(saudacao(as(5))).toBe('Bom dia');
    expect(saudacao(as(11, 59))).toBe('Bom dia');
    expect(saudacao(as(12))).toBe('Boa tarde');
    expect(saudacao(as(17, 59))).toBe('Boa tarde');
    expect(saudacao(as(18))).toBe('Boa noite');
    expect(saudacao(as(23, 59))).toBe('Boa noite');
    expect(saudacao(as(2))).toBe('Boa noite');
  });

  it('primeiro nome e iniciais', () => {
    expect(primeiroNome('  Maria   da Silva ')).toBe('Maria');
    expect(primeiroNome(null)).toBe('');
    expect(iniciais('maria da silva')).toBe('MS');
    expect(iniciais('Ana')).toBe('AN');
    expect(iniciais('')).toBe('?');
  });
});
