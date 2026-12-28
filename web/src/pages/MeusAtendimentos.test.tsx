// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import type { AtendimentoDetalhado, Perfil, SolicitacaoCorrecao, TipoAtendimento } from '../lib/types';

const m = vi.hoisted(() => ({
  perfil: null as unknown as Perfil,
  lista: [] as unknown[],
  solicitacoes: [] as unknown[],
  solicitar: vi.fn(),
  tipos: [] as unknown[],
}));

vi.mock('../lib/auth', () => ({
  useAuth: () => ({ perfil: m.perfil }),
  ehAdmin: (p: Perfil | null) => p?.papel === 'admin',
}));
vi.mock('../lib/supabase', () => {
  const cadeia = {
    select: () => cadeia,
    eq: () => cadeia,
    order: async () => ({ data: m.lista, error: null }),
  };
  return { supabase: { from: () => cadeia }, mensagemErro: (e: { message?: string }) => e?.message ?? 'erro' };
});
vi.mock('../lib/dados', () => ({
  SELECT_ATENDIMENTO: '*',
  nomesTipos: (a: AtendimentoDetalhado) => a.atendimento_tipos.map((t) => t.tipos_atendimento?.descricao ?? ''),
  solicitacoesDosAtendimentos: async () => m.solicitacoes,
  listarTipos: async () => m.tipos,
  solicitarCorrecao: m.solicitar,
  avisarCorrecoesAlteradas: () => {},
}));

import MeusAtendimentos from './MeusAtendimentos';
import { hojeISO } from '../lib/datas';

const TIPOS: TipoAtendimento[] = [
  { id: 1, grupo: 'INCLUSÃO', descricao: 'INCLUSÃO - A', ordem: 1, ativo: true },
  { id: 2, grupo: 'VISITAS', descricao: 'VISITAS - B', ordem: 2, ativo: true },
];

function atendimento(p: Partial<AtendimentoDetalhado>): AtendimentoDetalhado {
  return {
    id: 'a1',
    data: hojeISO(),
    funcionario_id: 'u1',
    cras_id: 'c1',
    nis: null,
    codigo_familiar: null,
    nome_rf: 'Maria',
    endereco: null,
    referencia: null,
    contato: '88999991234',
    observacoes: null,
    acoes_realizadas: null,
    inicio_em: '2026-12-28T12:00:00Z',
    fim_em: '2026-12-28T12:10:00Z',
    duracao_segundos: 600,
    created_at: '2026-12-28T12:10:00Z',
    updated_at: '2026-12-28T12:10:00Z',
    atendimento_tipos: [{ tipo_id: 1, tipos_atendimento: { descricao: 'INCLUSÃO - A', grupo: 'INCLUSÃO' } }],
    ...p,
  };
}

function perfil(papel: Perfil['papel']): Perfil {
  return { id: 'u1', nome: 'Ana', email: null, cras_id: 'c1', papel, ativo: true, created_at: '' };
}

function renderizar() {
  return render(
    <MemoryRouter>
      <MeusAtendimentos />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  m.lista = [atendimento({})];
  m.solicitacoes = [];
  m.tipos = TIPOS;
  m.solicitar.mockReset().mockResolvedValue('s-novo');
});
afterEach(cleanup);

describe('Meus atendimentos (v2)', () => {
  it('funcionário NÃO vê Editar; vê "Solicitar correção" e o tempo gasto', async () => {
    m.perfil = perfil('funcionario');
    renderizar();
    expect(await screen.findByRole('button', { name: 'Solicitar correção do atendimento de Maria' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Editar/ })).toBeNull();
    expect(screen.getAllByText('00:10:00').length).toBeGreaterThan(0);
  });

  it('coordenador também não edita', async () => {
    m.perfil = perfil('coordenador');
    renderizar();
    await screen.findByText('Maria');
    expect(screen.queryByRole('link', { name: /Editar/ })).toBeNull();
  });

  it('admin vê o link Editar', async () => {
    m.perfil = perfil('admin');
    renderizar();
    expect(await screen.findByRole('link', { name: 'Editar atendimento de Maria' })).toBeTruthy();
  });

  it('solicitação pendente: mostra badge e bloqueia nova', async () => {
    m.perfil = perfil('funcionario');
    m.solicitacoes = [
      { id: 's1', atendimento_id: 'a1', tipo: 'alteracao', status: 'pendente', created_at: '2026-12-28T13:00:00Z', motivo: 'x', resposta: null },
    ] as Partial<SolicitacaoCorrecao>[];
    renderizar();
    const botao = (await screen.findByRole('button', { name: /Correção pendente/ })) as HTMLButtonElement;
    expect(botao.disabled).toBe(true);
    expect(screen.getByText('Pendente')).toBeTruthy();
  });

  it('"Alterar dados" envia só as chaves alteradas, tipos null se não mudaram, e exige motivo', async () => {
    const user = userEvent.setup();
    m.perfil = perfil('funcionario');
    renderizar();
    await user.click(await screen.findByRole('button', { name: /Solicitar correção/ }));
    const form = screen.getByRole('form', { name: /Solicitar correção — Maria/ });
    const contato = within(form).getByLabelText('Contato') as HTMLInputElement;
    expect(contato.value).toBe('(88) 99999-1234');
    await user.clear(contato);
    await user.type(contato, '88a3666-1234xyz'); // letras são ignoradas
    expect(contato.value).toBe('(88) 3666-1234');
    await user.click(within(form).getByRole('button', { name: 'Enviar solicitação' }));
    expect(screen.getByText(/mínimo de 5 caracteres/)).toBeTruthy();
    expect(m.solicitar).not.toHaveBeenCalled();
    await user.type(within(form).getByLabelText(/Motivo da solicitação/), 'Telefone digitado errado');
    await user.click(within(form).getByRole('button', { name: 'Enviar solicitação' }));
    await waitFor(() => expect(m.solicitar).toHaveBeenCalled());
    expect(m.solicitar.mock.calls[0][0]).toEqual({
      atendimentoId: 'a1',
      tipo: 'alteracao',
      motivo: 'Telefone digitado errado',
      dados: { contato: '8836661234' },
      tipos: null,
    });
    expect(await screen.findByText(/Solicitação de correção enviada/)).toBeTruthy();
  });

  it('P10: NIS antigo inválido não bloqueia o pedido que altera outro campo', async () => {
    const user = userEvent.setup();
    m.perfil = perfil('funcionario');
    m.lista = [atendimento({ nis: '12345678901' /* DV errado, gravado antes da validação */ })];
    renderizar();
    await user.click(await screen.findByRole('button', { name: /Solicitar correção/ }));
    const form = screen.getByRole('form', { name: /Solicitar correção — Maria/ });
    await user.type(within(form).getByLabelText(/^Observações/), 'Família mudou de bairro');
    await user.type(within(form).getByLabelText(/Motivo da solicitação/), 'Faltou a observação');
    await user.click(within(form).getByRole('button', { name: 'Enviar solicitação' }));
    await waitFor(() => expect(m.solicitar).toHaveBeenCalled());
    expect(m.solicitar.mock.calls[0][0].dados).toEqual({ observacoes: 'Família mudou de bairro' });
  });

  it('v3: não permite propor NIS/endereço/ações vazios nem NIS inválido', async () => {
    const user = userEvent.setup();
    m.perfil = perfil('funcionario');
    m.lista = [atendimento({ nis: '12345678900', endereco: 'Rua A', acoes_realizadas: 'Orientação' })];
    renderizar();
    await user.click(await screen.findByRole('button', { name: /Solicitar correção/ }));
    const form = screen.getByRole('form', { name: /Solicitar correção — Maria/ });
    await user.clear(within(form).getByLabelText(/^Endereço/));
    await user.clear(within(form).getByLabelText(/^Ações realizadas/));
    await user.clear(within(form).getByLabelText(/^NIS/));
    await user.type(within(form).getByLabelText(/^NIS/), '123');
    await user.type(within(form).getByLabelText(/Motivo da solicitação/), 'Corrigir dados');
    await user.click(within(form).getByRole('button', { name: 'Enviar solicitação' }));
    expect(within(form).getByText('Informe o endereço.')).toBeTruthy();
    expect(within(form).getByText('Descreva as ações realizadas.')).toBeTruthy();
    expect(within(form).getByText(/NIS inválido/)).toBeTruthy();
    expect(document.activeElement).toBe(within(form).getByLabelText(/^NIS/));
    expect(m.solicitar).not.toHaveBeenCalled();
  });

  it('sem nenhuma alteração não envia', async () => {
    const user = userEvent.setup();
    m.perfil = perfil('funcionario');
    renderizar();
    await user.click(await screen.findByRole('button', { name: /Solicitar correção/ }));
    await user.type(screen.getByLabelText(/Motivo da solicitação/), 'Motivo qualquer');
    await user.click(screen.getByRole('button', { name: 'Enviar solicitação' }));
    expect(screen.getByText(/Nenhum dado foi alterado/)).toBeTruthy();
    expect(m.solicitar).not.toHaveBeenCalled();
  });

  it('"Excluir registro" envia p_dados e p_tipos nulos; tipos mudados vão como lista', async () => {
    const user = userEvent.setup();
    m.perfil = perfil('funcionario');
    renderizar();
    await user.click(await screen.findByRole('button', { name: /Solicitar correção/ }));
    await user.click(screen.getByRole('radio', { name: 'Excluir registro' }));
    expect(screen.queryByLabelText('Contato')).toBeNull();
    await user.type(screen.getByLabelText(/Motivo da solicitação/), 'Registro duplicado');
    await user.click(screen.getByRole('button', { name: 'Enviar solicitação' }));
    await waitFor(() => expect(m.solicitar).toHaveBeenCalled());
    expect(m.solicitar.mock.calls[0][0]).toMatchObject({ tipo: 'exclusao', dados: null, tipos: null });
  });

  it('mudança só nos tipos envia tipos e dados null', async () => {
    const user = userEvent.setup();
    m.perfil = perfil('funcionario');
    renderizar();
    await user.click(await screen.findByRole('button', { name: /Solicitar correção/ }));
    await user.click(await screen.findByRole('checkbox', { name: 'VISITAS - B' }));
    await user.type(screen.getByLabelText(/Motivo da solicitação/), 'Faltou a visita');
    await user.click(screen.getByRole('button', { name: 'Enviar solicitação' }));
    await waitFor(() => expect(m.solicitar).toHaveBeenCalled());
    expect(m.solicitar.mock.calls[0][0]).toMatchObject({ dados: null, tipos: [1, 2] });
  });
});
