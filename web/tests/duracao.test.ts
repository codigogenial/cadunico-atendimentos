import { describe, expect, it } from 'vitest';
import { DURACAO_MAXIMA_SEGUNDOS, duracaoPorExtenso, formatarDuracao } from '../src/lib/duracao';

describe('formatarDuracao', () => {
  it('formata hh:mm:ss', () => {
    expect(formatarDuracao(0)).toBe('00:00:00');
    expect(formatarDuracao(1)).toBe('00:00:01');
    expect(formatarDuracao(59)).toBe('00:00:59');
    expect(formatarDuracao(60)).toBe('00:01:00');
    expect(formatarDuracao(3661)).toBe('01:01:01');
    expect(formatarDuracao(DURACAO_MAXIMA_SEGUNDOS)).toBe('12:00:00');
    expect(formatarDuracao(360000)).toBe('100:00:00');
  });

  it('aceita string (bigint do PostgREST), trunca frações e protege valores inválidos', () => {
    expect(formatarDuracao('125')).toBe('00:02:05');
    expect(formatarDuracao(61.9)).toBe('00:01:01');
    expect(formatarDuracao(-5)).toBe('00:00:00');
    expect(formatarDuracao(null)).toBe('');
    expect(formatarDuracao(undefined)).toBe('');
    expect(formatarDuracao('')).toBe('');
    expect(formatarDuracao('abc')).toBe('');
    expect(formatarDuracao(Number.NaN)).toBe('');
  });

  it('por extenso (leitores de tela)', () => {
    expect(duracaoPorExtenso(0)).toBe('0 segundos');
    expect(duracaoPorExtenso(1)).toBe('1 segundo');
    expect(duracaoPorExtenso(3723)).toBe('1 hora, 2 minutos e 3 segundos');
    expect(duracaoPorExtenso(7200)).toBe('2 horas');
  });
});
