// @vitest-environment jsdom
(globalThis as unknown as { process: { env: Record<string, string> } }).process.env.TZ = 'America/Fortaleza';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

const m = vi.hoisted(() => ({ registros: [] as unknown[], erro: null as unknown }));

vi.mock('../../lib/supabase', () => {
  const b: Record<string, unknown> = {};
  for (const f of ['select', 'eq', 'order', 'limit']) b[f] = () => b;
  b.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: m.registros, error: m.erro }).then(ok);
  return { supabase: { from: () => b } };
});

import StatusBackup, { avaliarBackup } from './StatusBackup';
import type { RegistroOperacao } from '../../lib/types';

const MB = 1024 * 1024;
const reg = (created_at: string, status: 'ok' | 'falha', banco?: number): RegistroOperacao => ({
  id: 1, tipo: 'backup', status, detalhes: banco ? { banco_bytes: banco * MB } : {}, created_at,
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-28T12:00:00-03:00'));
  m.erro = null;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('Último backup (11.7)', () => {
  it('avalia atraso (> 8 dias), falha recente e banco > 400 MB', () => {
    const agora = new Date('2026-12-28T12:00:00-03:00');
    expect(avaliarBackup([reg('2026-12-27T06:30:00Z', 'ok', 120)], agora)).toMatchObject({ atrasado: false, bancoGrande: false, ultimoFalhou: false });
    expect(avaliarBackup([reg('2026-12-15T06:30:00Z', 'ok', 120)], agora).atrasado).toBe(true);
    expect(avaliarBackup([], agora).atrasado).toBe(true);
    expect(avaliarBackup([reg('2026-12-27T06:30:00Z', 'falha'), reg('2026-12-26T06:30:00Z', 'ok', 410)], agora)).toMatchObject({
      atrasado: false, ultimoFalhou: true, bancoGrande: true,
    });
  });

  it('mostra "Último backup: dd/mm/aaaa hh:mm (tamanho do banco X MB de 500 MB)" sem avisos quando em dia', async () => {
    m.registros = [reg('2026-12-27T06:30:00Z', 'ok', 123.4)];
    render(<StatusBackup />);
    expect(await screen.findByText(/27\/12\/2026 03:30/)).toBeTruthy();
    expect(screen.getByText(/tamanho do banco 123,4 MB de 500 MB/)).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('avisa backup atrasado e banco perto do limite', async () => {
    m.registros = [reg('2026-12-10T06:30:00Z', 'ok', 450)];
    render(<StatusBackup />);
    expect(await screen.findByText('Backup atrasado:')).toBeTruthy();
    expect(screen.getByText('Banco perto do limite:')).toBeTruthy();
  });
});
