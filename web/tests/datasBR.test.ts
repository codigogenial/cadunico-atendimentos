(globalThis as unknown as { process: { env: Record<string, string> } }).process.env.TZ = 'America/Fortaleza';

import { describe, expect, it } from 'vitest';
import {
  brParaISO,
  dataReal,
  formatarDataHora,
  formatarDataHoraSegundos,
  formatarHora,
  isoParaBR,
  isoValida,
  mascararDataBR,
} from '../src/lib/datas';

describe('isoParaBR / brParaISO', () => {
  it('converte nos dois sentidos', () => {
    expect(isoParaBR('2026-12-28')).toBe('28/12/2026');
    expect(brParaISO('28/12/2026')).toBe('2026-12-28');
    expect(brParaISO(isoParaBR('2024-02-29'))).toBe('2024-02-29');
    expect(brParaISO(' 01/01/2027 ')).toBe('2027-01-01');
  });

  it('rejeita datas que não existem no calendário', () => {
    expect(brParaISO('31/02/2026')).toBeNull();
    expect(brParaISO('29/02/2026')).toBeNull();
    expect(brParaISO('29/02/2028')).toBe('2028-02-29');
    expect(brParaISO('00/12/2026')).toBeNull();
    expect(brParaISO('12/13/2026')).toBeNull();
    expect(brParaISO('31/04/2026')).toBeNull();
    expect(isoParaBR('2026-02-30')).toBe('');
  });

  it('rejeita incompletos e formatos errados', () => {
    expect(brParaISO('28/12/26')).toBeNull();
    expect(brParaISO('2026-12-28')).toBeNull();
    expect(brParaISO('')).toBeNull();
    expect(brParaISO(null)).toBeNull();
    expect(isoParaBR('')).toBe('');
    expect(isoParaBR(undefined)).toBe('');
    expect(isoParaBR('28/12/2026')).toBe('');
  });

  it('dataReal / isoValida', () => {
    expect(dataReal(2026, 12, 31)).toBe(true);
    expect(dataReal(2026, 11, 31)).toBe(false);
    expect(dataReal(1800, 1, 1)).toBe(false);
    expect(isoValida('2026-12-28')).toBe(true);
    expect(isoValida('2026-12-32')).toBe(false);
    expect(isoValida('')).toBe(false);
  });
});

describe('mascararDataBR', () => {
  it('insere barras progressivamente e descarta não-dígitos', () => {
    expect(mascararDataBR('2')).toBe('2');
    expect(mascararDataBR('28')).toBe('28');
    expect(mascararDataBR('281')).toBe('28/1');
    expect(mascararDataBR('2812')).toBe('28/12');
    expect(mascararDataBR('28122')).toBe('28/12/2');
    expect(mascararDataBR('28122026')).toBe('28/12/2026');
    expect(mascararDataBR('28/12/2026999')).toBe('28/12/2026');
    expect(mascararDataBR('a2b8-1.2')).toBe('28/12');
    expect(mascararDataBR('')).toBe('');
  });

  it('aceita colar uma data ISO', () => {
    expect(mascararDataBR('2026-12-28')).toBe('28/12/2026');
  });

  it('edição no meio mantém cada parte no lugar (regressão: "/12/2026" virava "12/20/26")', () => {
    expect(mascararDataBR('/12/2026')).toBe('/12/2026');
    expect(mascararDataBR('1/12/2026')).toBe('1/12/2026');
    expect(mascararDataBR('28//2026')).toBe('28//2026');
    expect(mascararDataBR('28/12/')).toBe('28/12/');
    expect(mascararDataBR('5/')).toBe('5/');
  });

  it('apagar uma barra no meio refaz a máscara a partir dos dígitos', () => {
    expect(mascararDataBR('2812/2026')).toBe('28/12/2026');
    expect(mascararDataBR('28/122026')).toBe('28/12/2026');
    expect(mascararDataBR('05/032')).toBe('05/03/2');
  });

  it('colar com outros separadores ou com hora', () => {
    expect(mascararDataBR('28.12.2026')).toBe('28/12/2026');
    expect(mascararDataBR('28-12-2026')).toBe('28/12/2026');
    expect(mascararDataBR('28/12/2026 10:30')).toBe('28/12/2026');
  });
});

describe('data/hora em pt-BR 24h', () => {
  it('formata no fuso local, independente do idioma do navegador', () => {
    expect(formatarDataHora('2026-12-28T17:05:09Z')).toBe('28/12/2026 14:05');
    expect(formatarDataHoraSegundos('2026-12-28T17:05:09Z')).toBe('28/12/2026 14:05:09');
    expect(formatarHora('2026-12-29T02:30:00Z')).toBe('23:30');
    expect(formatarDataHora('2026-12-28T03:00:00Z')).toBe('28/12/2026 00:00');
    expect(formatarHora(null)).toBe('');
    expect(formatarDataHoraSegundos('x')).toBe('');
  });
});
