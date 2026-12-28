// @vitest-environment jsdom
(globalThis as unknown as { process: { env: Record<string, string> } }).process.env.TZ = 'America/Fortaleza';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

// Painel v2: tempo total/médio por atendimento (sem dupla contagem por tipo) e CSV pt-BR.
const m = vi.hoisted(() => ({
  linhas: [] as unknown[],
  detalhe: [] as unknown[],
  csv: [] as { nome: string; conteudo: string }[],
}));

function consulta(resultado: () => unknown[]) {
  const q: Record<string, unknown> = {};
  for (const f of ['select', 'gte', 'lte', 'eq', 'order']) q[f] = () => q;
  q.range = async () => ({ data: resultado(), error: null });
  return q;
}

vi.mock('../lib/supabase', () => ({
  supabase: {
    rpc: async () => ({ data: m.linhas, error: null }),
    from: () => consulta(() => m.detalhe),
  },
  mensagemErro: (e: { message?: string }) => e?.message ?? 'erro',
}));
vi.mock('../lib/auth', () => ({
  useAuth: () => ({ perfil: { id: 'adm', nome: 'Admin', papel: 'admin', cras_id: null, ativo: true } }),
}));
vi.mock('../lib/dados', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/dados')>()),
  listarCras: async () => [{ id: 'c1', nome: 'CRAS I', ativo: true, created_at: '' }],
  listarPerfis: async () => [],
}));
vi.mock('../lib/csv', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/csv')>()),
  baixarCSV: (nome: string, conteudo: string) => m.csv.push({ nome, conteudo }),
}));

import Painel from './Painel';

const tipos = (ids: number[]) => ids.map((id) => ({ tipo_id: id, tipos_atendimento: { descricao: `TIPO ${id}`, grupo: 'G' } }));

beforeEach(() => {
  m.csv = [];
  // A1 tem 2 tipos e 100 s; A2 tem 1 tipo e 50 s; A3 é da v1 (sem tempo).
  m.detalhe = [
    { id: 'a1', data: '2026-12-28', funcionario_id: 'f1', cras_id: 'c1', nome_rf: 'Maria', nis: null, inicio_em: '2026-12-28T12:00:00Z', fim_em: '2026-12-28T12:01:40Z', duracao_segundos: 100, atendimento_tipos: tipos([1, 2]), perfis: { nome: 'Ana' }, cras: { nome: 'CRAS I' } },
    { id: 'a2', data: '2026-12-28', funcionario_id: 'f1', cras_id: 'c1', nome_rf: 'José', nis: null, inicio_em: '2026-12-28T13:00:00Z', fim_em: '2026-12-28T13:00:50Z', duracao_segundos: 50, atendimento_tipos: tipos([1]), perfis: { nome: 'Ana' }, cras: { nome: 'CRAS I' } },
    { id: 'a3', data: '2026-12-01', funcionario_id: 'f1', cras_id: 'c1', nome_rf: 'Antigo', nis: null, inicio_em: null, fim_em: null, duracao_segundos: null, atendimento_tipos: tipos([2]), perfis: { nome: 'Ana' }, cras: { nome: 'CRAS I' } },
  ];
  // RPC: tempo por tipo conta A1 nos 2 tipos (soma das linhas = 250 s > 150 s reais).
  m.linhas = [
    { tipo_id: 1, grupo: 'G', descricao: 'TIPO 1', cras_id: 'c1', cras_nome: 'CRAS I', funcionario_id: 'f1', funcionario_nome: 'Ana', total: '2', tempo_total_segundos: '150' },
    { tipo_id: 2, grupo: 'G', descricao: 'TIPO 2', cras_id: 'c1', cras_nome: 'CRAS I', funcionario_id: 'f1', funcionario_nome: 'Ana', total: '2', tempo_total_segundos: '100' },
  ];
});
afterEach(cleanup);

describe('Painel (v2) — tempo e CSV', () => {
  it('tempo total e médio contam cada atendimento uma vez (sem somar tipos)', async () => {
    render(<Painel />);
    const total = await screen.findByText('tempo total registrado');
    expect(total.previousElementSibling?.textContent).toBe('00:02:30');
    const media = screen.getByText(/tempo médio por atendimento/);
    expect(media.textContent).toMatch(/2 com tempo registrado/);
    expect(media.previousElementSibling?.textContent).toBe('00:01:15');
    // Tabela por funcionário: tempo 150 s (não 250 s da soma por tipo).
    const tabelaFunc = screen.getByRole('heading', { name: 'Totais por funcionário' }).parentElement as HTMLElement;
    const linhaAna = within(tabelaFunc).getByRole('cell', { name: 'Ana' }).closest('tr') as HTMLElement;
    expect(within(linhaAna).getByText('00:02:30')).toBeTruthy();
    expect(within(linhaAna).getByText('00:01:15')).toBeTruthy();
  });

  it('CSV detalhado traz Início/Fim em dd/mm/aaaa hh:mm:ss e Duração hh:mm:ss, separador ;', async () => {
    const user = userEvent.setup();
    render(<Painel />);
    await user.click(await screen.findByRole('button', { name: 'Exportar atendimentos (CSV)' }));
    const [{ nome, conteudo }] = m.csv;
    expect(nome).toMatch(/^atendimentos_\d{4}-\d{2}-\d{2}_a_\d{4}-\d{2}-\d{2}\.csv$/);
    const linhas = conteudo.replace('\uFEFF', '').split('\r\n');
    expect(linhas[0]).toContain('Data;CRAS;Funcionário;NIS;Código familiar;Nome RF;Tipos de atendimento;Início;Fim;Duração (hh:mm:ss)');
    expect(linhas[1]).toContain('28/12/2026;CRAS I;Ana;;;Maria;TIPO 1 | TIPO 2;28/12/2026 09:00:00;28/12/2026 09:01:40;00:01:40');
    // Atendimento antigo: colunas de tempo vazias.
    expect(linhas[3]).toContain('01/12/2026;CRAS I;Ana;;;Antigo;TIPO 2;;;');
  });

  it('CSV resumo deixa claro que o tempo é somado por tipo', async () => {
    const user = userEvent.setup();
    render(<Painel />);
    await user.click(await screen.findByRole('button', { name: 'Exportar resumo (CSV)' }));
    const linhas = m.csv[0].conteudo.replace('\uFEFF', '').split('\r\n');
    expect(linhas[0]).toBe('CRAS;Funcionário;Grupo;Tipo de atendimento;Total;Tempo (hh:mm:ss, soma por tipo)');
    expect(linhas[1]).toBe('CRAS I;Ana;G;TIPO 1;2;00:02:30');
  });
});
