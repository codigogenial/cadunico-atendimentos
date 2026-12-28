// Fixa o fuso do processo no do Ceará (UTC-3, sem horário de verão) antes de qualquer Date.
(globalThis as unknown as { process: { env: Record<string, string> } }).process.env.TZ = 'America/Fortaleza';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fimMesISO, formatarData, formatarDataHora, hojeISO, inicioMesISO } from '../src/lib/datas';

describe('datas', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('o fuso de teste está ativo (UTC-3)', () => {
    vi.setSystemTime(new Date('2026-12-28T12:00:00Z'));
    expect(new Date().getHours()).toBe(9);
  });

  it('hojeISO usa a data LOCAL, não a UTC (virada às 21h de Fortaleza)', () => {
    // 23:30 em Fortaleza = 02:30 UTC do dia seguinte
    vi.setSystemTime(new Date('2026-12-29T02:30:00Z'));
    expect(new Date().toISOString().slice(0, 10)).toBe('2026-12-29'); // armadilha do toISOString
    expect(hojeISO()).toBe('2026-12-28');
    // 00:30 em Fortaleza do dia 29
    vi.setSystemTime(new Date('2026-12-29T03:30:00Z'));
    expect(hojeISO()).toBe('2026-12-29');
  });

  it('hojeISO preenche mês e dia com dois dígitos', () => {
    vi.setSystemTime(new Date('2027-01-05T15:00:00Z'));
    expect(hojeISO()).toBe('2027-01-05');
    expect(hojeISO(new Date(2026, 8, 9))).toBe('2026-09-09');
  });

  it('virada de ano no fuso local', () => {
    vi.setSystemTime(new Date('2027-01-01T02:59:00Z')); // 31/12/2026 23:59 local
    expect(hojeISO()).toBe('2026-12-31');
    expect(inicioMesISO()).toBe('2026-12-01');
    expect(fimMesISO()).toBe('2026-12-31');
  });

  it('início e fim do mês atual (inclui ano bissexto)', () => {
    vi.setSystemTime(new Date('2028-02-10T12:00:00Z'));
    expect(inicioMesISO()).toBe('2028-02-01');
    expect(fimMesISO()).toBe('2028-02-29');
    vi.setSystemTime(new Date('2027-02-10T12:00:00Z'));
    expect(fimMesISO()).toBe('2027-02-28');
    expect(fimMesISO(new Date(2026, 3, 15))).toBe('2026-04-30');
  });

  it('formatarData converte AAAA-MM-DD para DD/MM/AAAA sem mexer no fuso', () => {
    expect(formatarData('2026-12-28')).toBe('28/12/2026');
    expect(formatarData('2026-01-01')).toBe('01/01/2026'); // não vira 31/12 por causa de UTC
    expect(formatarData('')).toBe('');
    expect(formatarData(null)).toBe('');
    expect(formatarData(undefined)).toBe('');
    expect(formatarData('28/12/2026')).toBe('28/12/2026'); // formato desconhecido: devolve como veio
  });

  it('formatarData de timestamp (created_at, entregue_em, publicada_em) usa a data LOCAL, não a de UTC (regressão v5)', () => {
    // 28/12 às 22:30 no fuso local: em Fortaleza o Supabase devolve '2026-12-29T01:30:00+00:00'.
    const noite = new Date(2026, 11, 28, 22, 30);
    expect(formatarData(noite.toISOString())).toBe('28/12/2026');
    expect(formatarData(noite.toISOString().replace('Z', '+00:00'))).toBe('28/12/2026');
    expect(formatarData('2026-12-29T01:30:00+00:00')).toBe('28/12/2026'); // TZ do teste = America/Fortaleza
    expect(formatarData('2026-12-28T23:59:00Z')).toBe('28/12/2026');
    const madrugada = new Date(2026, 0, 1, 0, 15);
    expect(formatarData(madrugada.toISOString())).toBe('01/01/2026');
  });

  it('formatarDataHora mostra data/hora local em pt-BR', () => {
    const s = formatarDataHora('2026-12-29T02:30:00Z');
    expect(s).toContain('28/12/2026');
    expect(s).toContain('23:30');
    expect(formatarDataHora(null)).toBe('');
    expect(formatarDataHora('não é data')).toBe('');
  });
});
