import { describe, expect, it } from 'vitest';
import { somenteDigitos, validarCodigoFamiliar, validarNIS } from '../src/lib/validacao';

const PESOS = [3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

/** Calcula o NIS completo (11 dígitos) a partir dos 10 primeiros, pelo algoritmo oficial. */
function nisComDV(base10: string): string {
  const soma = base10.split('').reduce((s, d, i) => s + Number(d) * PESOS[i], 0);
  const resto = soma % 11;
  return base10 + String(resto < 2 ? 0 : 11 - resto);
}

describe('somenteDigitos', () => {
  it('remove máscara, espaços e letras', () => {
    expect(somenteDigitos('123.45678.90-0')).toBe('12345678900');
    expect(somenteDigitos(' 12 34 ab ')).toBe('1234');
    expect(somenteDigitos('(88) 9 9999-0000')).toBe('88999990000');
  });
  it('trata null/undefined/vazio como string vazia', () => {
    expect(somenteDigitos(null)).toBe('');
    expect(somenteDigitos(undefined)).toBe('');
    expect(somenteDigitos('')).toBe('');
    expect(somenteDigitos('abc')).toBe('');
  });
});

describe('validarNIS', () => {
  // Valores calculados à mão: pesos 3,2,9,8,7,6,5,4,3,2; dv = resto<2 ? 0 : 11-resto
  it.each([
    ['12345678900', 'soma 231, resto 0 → dv 0'],
    ['20000000005', 'soma 6, resto 6 → dv 5'],
    ['10000000016', 'soma 5, resto 5 → dv 6'],
    ['00000000051', 'soma 10, resto 10 → dv 1'],
    ['00000000060', 'soma 12, resto 1 → dv 0'],
    ['00000000094', 'soma 18, resto 7 → dv 4'],
  ])('aceita %s (%s)', (nis) => {
    expect(validarNIS(nis)).toBe(true);
  });

  it('aceita NIS gerados pelo algoritmo para várias bases', () => {
    const bases = ['1234567890', '2091234567', '1700000001', '1987654321', '1010101010', '1357924680'];
    for (const b of bases) expect(validarNIS(nisComDV(b))).toBe(true);
  });

  it('rejeita qualquer dígito verificador diferente do correto', () => {
    const ok = nisComDV('2091234567');
    for (let d = 0; d <= 9; d++) {
      const candidato = ok.slice(0, 10) + d;
      expect(validarNIS(candidato)).toBe(candidato === ok);
    }
  });

  it('rejeita tamanho errado, máscara, letras e vazio', () => {
    expect(validarNIS('')).toBe(false);
    expect(validarNIS('123')).toBe(false);
    expect(validarNIS('1234567890')).toBe(false); // 10 dígitos
    expect(validarNIS('123456789000')).toBe(false); // 12 dígitos
    expect(validarNIS('123.45678.90-0')).toBe(false); // com máscara (o form remove antes)
    expect(validarNIS('1234567890a')).toBe(false);
    expect(validarNIS(' 12345678900')).toBe(false);
  });

  it('rejeita sequências repetidas mesmo quando o DV "fecharia"', () => {
    for (let d = 0; d <= 9; d++) expect(validarNIS(String(d).repeat(11))).toBe(false);
  });

  it('não quebra com valores não-string vindos de fora', () => {
    expect(validarNIS(null as unknown as string)).toBe(false);
    expect(validarNIS(12345678900 as unknown as string)).toBe(false);
  });
});

describe('validarCodigoFamiliar', () => {
  it('aceita de 1 a 11 dígitos', () => {
    expect(validarCodigoFamiliar('1')).toBe(true);
    expect(validarCodigoFamiliar('0123456789')).toBe(true);
    expect(validarCodigoFamiliar('12345678901')).toBe(true);
  });
  it('rejeita vazio, mais de 11 dígitos e não numéricos', () => {
    expect(validarCodigoFamiliar('')).toBe(false);
    expect(validarCodigoFamiliar('123456789012')).toBe(false);
    expect(validarCodigoFamiliar('12a')).toBe(false);
    expect(validarCodigoFamiliar('12-3')).toBe(false);
    expect(validarCodigoFamiliar(' 12')).toBe(false);
  });
});
