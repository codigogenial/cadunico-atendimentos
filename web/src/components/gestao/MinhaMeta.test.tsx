// @vitest-environment jsdom
(globalThis as unknown as { process: { env: Record<string, string> } }).process.env.TZ = 'America/Fortaleza';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const m = vi.hoisted(() => ({ linhas: [] as unknown[], chamadas: [] as unknown[] }));

vi.mock('../../lib/auth', () => ({
  useAuth: () => ({ perfil: { id: 'f1', nome: 'Ana Souza', papel: 'funcionario', cras_id: 'c1', ativo: true }, crasNome: 'CRAS I' }),
  podeVerPainel: () => false,
}));
vi.mock('../../lib/resumoHoje', () => ({ useResumoHoje: () => ({ quantidade: 3, segundos: 0, carregado: true }), EVENTO_ATENDIMENTO_SALVO: 'x' }));
vi.mock('../../lib/dados', () => ({ listarTipos: async () => [] }));
vi.mock('../../lib/dadosGestao', () => ({
  buscarDesempenhoMetas: async (f: unknown) => {
    m.chamadas.push(f);
    return m.linhas;
  },
}));

import Saudacao, { REFERENCIA_ANEL, referenciaAnel } from '../Saudacao';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-28T12:00:00-03:00'));
  m.chamadas = [];
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('Minha meta e anel do banner (v5: desempenho_metas)', () => {
  it('referência do anel: meta diária quando existe, senão 10', () => {
    expect(referenciaAnel(null)).toBe(REFERENCIA_ANEL);
    expect(referenciaAnel(12.5)).toBe(12.5);
  });

  it('com meta: meta ajustada por férias, esperado até hoje e anel com a meta por dia', async () => {
    // Alvo 200, 22 dias úteis, 17 disponíveis (5 dias de férias) → meta do mês 154,5 (critério G-E1).
    m.linhas = [
      {
        meta_id: 'm1', funcionario_id: 'f1', funcionario_nome: 'Ana Souza', cras_id: 'c1', cras_nome: 'CRAS I', mes: '2026-12-01',
        indicador: 'atendimentos', tipo_id: null, grupo: null, alvo: 200, dias_disponiveis_mes: 17, dias_disponiveis_periodo: 15,
        dias_ausencia_periodo: 5, ausencias_resumo: '5 dias (Férias)', alvo_ajustado: 136.36, realizado: 120, percentual: 88,
        projecao: 136, status: 'em_risco', dias_uteis_mes: 22,
      },
    ];
    render(<MemoryRouter><Saudacao /></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: 'Minha meta — dezembro de 2026' })).toBeTruthy();
    expect(m.chamadas).toEqual([{ inicio: '2026-12-01', fim: '2026-12-28', cras: null, funcionario: 'f1' }]);
    // 200 ÷ 22 = 9,09 → 9,1 por dia disponível.
    expect(screen.getByRole('img', { name: '3 atendimento(s) registrado(s) hoje de uma meta diária de 9,1' })).toBeTruthy();
    expect(screen.getByText('120 de 154,5')).toBeTruthy();
    expect(screen.getByText('136,4 (88%)')).toBeTruthy();
    expect(screen.getByText('17')).toBeTruthy();
    expect(screen.getByText('Em risco')).toBeTruthy();
    expect(screen.getByText('Ausências no mês: 5 dias (Férias).')).toBeTruthy();
    expect(screen.queryByText(/ainda não são descontados/)).toBeNull();
  });

  it('sem meta: sem cartão e anel com a referência padrão', async () => {
    m.linhas = [];
    render(<MemoryRouter><Saudacao /></MemoryRouter>);
    await vi.waitFor(() => expect(m.chamadas.length).toBe(1));
    expect(screen.queryByRole('heading', { name: /Minha meta/ })).toBeNull();
    expect(screen.getByRole('img', { name: '3 atendimento(s) registrado(s) hoje' })).toBeTruthy();
  });
});
