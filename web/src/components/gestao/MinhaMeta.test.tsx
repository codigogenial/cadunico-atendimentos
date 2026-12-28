// @vitest-environment jsdom
(globalThis as unknown as { process: { env: Record<string, string> } }).process.env.TZ = 'America/Fortaleza';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const m = vi.hoisted(() => ({ metas: [] as unknown[], diario: [] as unknown[], chamadas: [] as unknown[] }));

vi.mock('../../lib/auth', () => ({
  useAuth: () => ({ perfil: { id: 'f1', nome: 'Ana Souza', papel: 'funcionario', cras_id: 'c1', ativo: true }, crasNome: 'CRAS I' }),
  podeVerPainel: () => false,
}));
vi.mock('../../lib/resumoHoje', () => ({ useResumoHoje: () => ({ quantidade: 3, segundos: 0, carregado: true }), EVENTO_ATENDIMENTO_SALVO: 'x' }));
vi.mock('../../lib/dados', () => ({ listarTipos: async () => [] }));
vi.mock('../../lib/dadosGestao', () => ({
  listarMetas: async (meses: string[], uid: string) => {
    m.chamadas.push({ meses, uid });
    return m.metas;
  },
  buscarDesempenhoDiario: async () => m.diario,
  buscarPorTipo: async () => [],
}));

import Saudacao, { REFERENCIA_ANEL, referenciaAnel } from '../Saudacao';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-28T12:00:00-03:00'));
  m.chamadas = [];
  m.diario = [{ dia: '2026-12-01', funcionario_id: 'f1', funcionario_nome: 'Ana', cras_id: 'c1', cras_nome: 'CRAS I', atendimentos: '180', segundos: '0' }];
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('Minha meta e anel do banner (v4)', () => {
  it('referência do anel: meta diária quando existe, senão 10', () => {
    expect(referenciaAnel(null)).toBe(REFERENCIA_ANEL);
    expect(referenciaAnel(12.5)).toBe(12.5);
  });

  it('com meta: cartão com progresso do mês e anel usando a meta diária', async () => {
    m.metas = [{ id: 'm1', funcionario_id: 'f1', mes: '2026-12-01', indicador: 'atendimentos', tipo_id: null, alvo: 230, observacao: null }];
    render(<MemoryRouter><Saudacao /></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: 'Minha meta — dezembro de 2026' })).toBeTruthy();
    expect(m.chamadas).toEqual([{ meses: ['2026-12-01'], uid: 'f1' }]);
    expect(screen.getByRole('img', { name: '3 atendimento(s) registrado(s) hoje de uma meta diária de 10' })).toBeTruthy();
    // 180 de 230; esperado até 28/12 (20 de 23 dias úteis) = 200 → 90%; ritmo projeta 207 < 230 → Em risco.
    expect(screen.getByText('180 de 230')).toBeTruthy();
    expect(screen.getByText('200 (90%)')).toBeTruthy();
    expect(screen.getByText('Em risco')).toBeTruthy();
    expect(screen.getByText(/Feriados e ausências ainda não são descontados/)).toBeTruthy();
  });

  it('sem meta: sem cartão e anel com a referência padrão', async () => {
    m.metas = [];
    render(<MemoryRouter><Saudacao /></MemoryRouter>);
    await vi.waitFor(() => expect(m.chamadas.length).toBe(1));
    expect(screen.queryByRole('heading', { name: /Minha meta/ })).toBeNull();
    expect(screen.getByRole('img', { name: '3 atendimento(s) registrado(s) hoje' })).toBeTruthy();
  });
});
