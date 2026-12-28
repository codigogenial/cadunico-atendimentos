// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AtendimentoDetalhado, SolicitacaoCorrecao } from '../lib/types';

const m = vi.hoisted(() => ({
  solicitacoes: [] as unknown[],
  atendimentos: [] as unknown[],
  revisar: vi.fn(),
  listar: vi.fn(),
}));

vi.mock('../lib/supabase', () => ({ supabase: null, mensagemErro: (e: { message?: string }) => e?.message ?? 'erro' }));
vi.mock('../lib/dados', () => ({
  listarSolicitacoes: m.listar,
  atendimentosPorIds: async () => m.atendimentos,
  nomesPerfis: async () => new Map([['u1', 'Ana Souza']]),
  listarTipos: async () => [
    { id: 1, grupo: 'G', descricao: 'TIPO UM', ordem: 1, ativo: true },
    { id: 2, grupo: 'G', descricao: 'TIPO DOIS', ordem: 2, ativo: true },
  ],
  revisarCorrecao: m.revisar,
  avisarCorrecoesAlteradas: () => {},
  contarSolicitacoesPorStatus: async () => ({ pendente: 2, aprovada: 5, rejeitada: 1, cancelada: 0, '': 8 }),
}));

import Correcoes from './Correcoes';

function sol(p: Partial<SolicitacaoCorrecao>): SolicitacaoCorrecao {
  return {
    id: 's1',
    atendimento_id: 'a1',
    solicitante_id: 'u1',
    tipo: 'alteracao',
    motivo: 'Data digitada errada',
    dados_propostos: { data: '2026-12-27' },
    tipos_propostos: [1, 2],
    status: 'pendente',
    revisor_id: null,
    resposta: null,
    revisado_em: null,
    created_at: '2026-12-28T13:00:00Z',
    ...p,
  };
}

const AT = {
  id: 'a1',
  data: '2026-12-28',
  nome_rf: 'Maria',
  created_at: '2026-12-28T12:00:00Z',
  duracao_segundos: 90,
  perfis: { nome: 'Ana Souza' },
  cras: { nome: 'CRAS I' },
  atendimento_tipos: [{ tipo_id: 1, tipos_atendimento: { descricao: 'TIPO UM', grupo: 'G' } }],
} as unknown as AtendimentoDetalhado;

beforeEach(() => {
  m.solicitacoes = [sol({})];
  m.atendimentos = [AT];
  m.listar.mockReset().mockImplementation(async () => m.solicitacoes);
  m.revisar.mockReset().mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Correções (admin)', () => {
  it('lista pendentes por padrão com tabela atual × proposto só dos campos alterados', async () => {
    render(<Correcoes />);
    expect(await screen.findByText('Data digitada errada')).toBeTruthy();
    expect(m.listar).toHaveBeenCalledWith('pendente');
    expect(screen.getAllByText('Ana Souza').length).toBeGreaterThan(0);
    const tabela = screen.getByRole('table');
    const linhas = within(tabela).getAllByRole('row');
    expect(linhas).toHaveLength(3); // cabeçalho + data + tipos
    expect(within(linhas[1]).getByText('28/12/2026')).toBeTruthy();
    expect(within(linhas[1]).getByText('27/12/2026')).toBeTruthy();
    expect(within(linhas[2]).getByText('TIPO UM')).toBeTruthy();
    expect(within(linhas[2]).getByText('TIPO DOIS; TIPO UM')).toBeTruthy();
    expect(screen.queryByText('Nome do RF')).toBeNull();
    // Pílulas de filtro com contagem
    expect(screen.getByRole('button', { name: 'Pendentes 2' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('Aprovar chama revisar_correcao com p_aprovar = true (após confirmação)', async () => {
    const user = userEvent.setup();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<Correcoes />);
    await user.click(await screen.findByRole('button', { name: 'Aprovar' }));
    await waitFor(() => expect(m.revisar).toHaveBeenCalledWith('s1', true, null));
    expect(await screen.findByText('Solicitação aprovada e aplicada.')).toBeTruthy();
  });

  it('Rejeitar exige resposta', async () => {
    const user = userEvent.setup();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<Correcoes />);
    await user.click(await screen.findByRole('button', { name: 'Rejeitar' }));
    expect(screen.getByRole('alert').textContent).toMatch(/escreva a resposta/);
    expect(m.revisar).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText(/Resposta ao solicitante/), 'A data está correta.');
    await user.click(screen.getByRole('button', { name: 'Rejeitar' }));
    await waitFor(() => expect(m.revisar).toHaveBeenCalledWith('s1', false, 'A data está correta.'));
  });

  it('exclusão de atendimento já apagado usa o snapshot; filtro "Todas" recarrega', async () => {
    const user = userEvent.setup();
    m.solicitacoes = [
      sol({ tipo: 'exclusao', atendimento_id: null, status: 'aprovada', dados_propostos: null, tipos_propostos: null, snapshot: { nome_rf: 'José', data: '2026-12-20' } }),
    ];
    render(<Correcoes />);
    expect(await screen.findByText(/Excluir registro — José \(20\/12\/2026\)/)).toBeTruthy();
    expect(screen.getByText(/Registro não existe mais/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Aprovar' })).toBeNull();
    await user.click(screen.getByRole('button', { name: /^Todas/ }));
    await waitFor(() => expect(m.listar).toHaveBeenLastCalledWith(null));
  });

  it('rejeitar com resposta só de espaços não chama o servidor; cancelar o confirm também não', async () => {
    const user = userEvent.setup();
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<Correcoes />);
    await user.type(await screen.findByLabelText(/Resposta ao solicitante/), '    ');
    await user.click(screen.getByRole('button', { name: 'Rejeitar' }));
    expect(screen.getByRole('alert').textContent).toMatch(/escreva a resposta/);
    expect(confirmar).not.toHaveBeenCalled();
    await user.clear(screen.getByLabelText(/Resposta ao solicitante/));
    await user.type(screen.getByLabelText(/Resposta ao solicitante/), 'Não procede');
    await user.click(screen.getByRole('button', { name: 'Rejeitar' }));
    expect(confirmar).toHaveBeenCalledTimes(1);
    expect(m.revisar).not.toHaveBeenCalled();
  });

  it('erro do servidor na revisão aparece em português e mantém a solicitação na tela', async () => {
    const user = userEvent.setup();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    m.revisar.mockRejectedValue({ message: 'Esta solicitação já foi revisada ou cancelada.' });
    render(<Correcoes />);
    await user.click(await screen.findByRole('button', { name: 'Aprovar' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Não foi possível concluir a revisão\. Esta solicitação já foi revisada/);
    expect(screen.getByRole('button', { name: 'Aprovar' })).toBeTruthy();
  });

  it('pendente cujo atendimento foi excluído: sem "Aprovar" (o servidor recusaria), só rejeitar', async () => {
    const user = userEvent.setup();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    m.solicitacoes = [sol({ atendimento_id: null, snapshot: { nome_rf: 'José', data: '2026-12-20', tipos: [1] } })];
    m.atendimentos = [];
    render(<Correcoes />);
    expect(await screen.findByText(/Alterar dados — José \(20\/12\/2026\)/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Aprovar' })).toBeNull();
    expect(screen.getByText(/não existe mais: rejeite/)).toBeTruthy();
    await user.type(screen.getByLabelText(/Resposta ao solicitante/), 'Registro excluído');
    await user.click(screen.getByRole('button', { name: 'Rejeitar' }));
    await waitFor(() => expect(m.revisar).toHaveBeenCalledWith('s1', false, 'Registro excluído'));
  });
});
