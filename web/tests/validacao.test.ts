import { describe, expect, it } from 'vitest';
import { somenteDigitos, validarNIS } from '../src/lib/validacao';
import { gerarCSV } from '../src/lib/csv';

// Gera um NIS válido a partir de 10 dígitos base, usando o mesmo algoritmo do contrato.
function comDV(base: string): string {
  const pesos = [3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const soma = base.split('').reduce((s, d, i) => s + Number(d) * pesos[i], 0);
  const resto = soma % 11;
  return base + (resto < 2 ? 0 : 11 - resto);
}

describe('validacao', () => {
  it('somenteDigitos remove máscara', () => {
    expect(somenteDigitos('123.456.789-01')).toBe('12345678901');
  });

  it('validarNIS aceita DV correto e rejeita incorreto/tamanho errado', () => {
    const ok = comDV('1234567890');
    expect(validarNIS(ok)).toBe(true);
    const errado = ok.slice(0, 10) + ((Number(ok[10]) + 1) % 10);
    expect(validarNIS(errado)).toBe(false);
    expect(validarNIS('123')).toBe(false);
    expect(validarNIS('00000000000')).toBe(false);
  });
});

describe('csv', () => {
  it('gera BOM, separador ; e neutraliza fórmula', () => {
    const csv = gerarCSV([{ a: '=1+1', b: 'x;y' }], [
      { chave: 'a', titulo: 'A' },
      { chave: 'b', titulo: 'B' },
    ]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toBe('\uFEFFA;B\r\n\'=1+1;"x;y"\r\n');
  });
});
