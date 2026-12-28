// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Cras, Perfil } from '../lib/types';

const C1 = '11111111-1111-4111-8111-111111111111';
const m = vi.hoisted(() => ({
  invoke: vi.fn(),
  listarPerfis: vi.fn(),
  writeText: vi.fn(),
}));

vi.mock('../lib/supabase', () => ({
  supabase: { functions: { invoke: m.invoke } },
  mensagemErro: (e: { message?: string }) => e?.message ?? 'erro',
}));
vi.mock('../lib/auth', () => ({
  useAuth: () => ({ perfil: { id: 'eu', nome: 'Admin', papel: 'admin', ativo: true } as Perfil, recarregarPerfil: vi.fn() }),
}));
vi.mock('../lib/dados', () => ({
  listarPerfis: m.listarPerfis,
  listarCras: vi.fn(async () => [{ id: C1, nome: 'CRAS I', ativo: true, created_at: '' }] as Cras[]),
  listarTipos: vi.fn(async () => []),
  atualizarPerfil: vi.fn(),
}));
vi.mock('../components/EditorFoto', () => ({ default: () => null }));
vi.mock('../components/admin/StatusBackup', () => ({ default: () => null }));

import Administracao from './Administracao';

const perfil = (p: Partial<Perfil>): Perfil => ({
  id: 'x', nome: 'X', email: 'x@x.com', cras_id: C1, papel: 'funcionario', ativo: true, created_at: '', ...p,
});
const SENHA = 'Kp7#xYz2Qw9m';

beforeEach(() => {
  vi.clearAllMocks();
  m.listarPerfis.mockResolvedValue([
    perfil({ id: 'eu', nome: 'Admin', papel: 'admin' }),
    perfil({ id: 'u2', nome: 'Bruna' }),
    perfil({ id: 'u3', nome: 'Carlos', ativo: false }),
  ]);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: m.writeText }, configurable: true });
  m.writeText.mockResolvedValue(undefined);
});
afterEach(cleanup);

const cartao = (nome: string) => screen.getByRole('heading', { name: nome, level: 3 }).closest('li') as HTMLElement;

describe('Administração → Usuários (v5.1)', () => {
  it('Novo usuário: cria, mostra a senha UMA vez com Copiar, limpa ao fechar e recarrega a lista', async () => {
    m.invoke.mockResolvedValue({ data: { id: 'n1', senha_provisoria: SENHA }, error: null });
    render(<Administracao />);
    await screen.findByRole('heading', { name: 'Bruna' });
    fireEvent.click(screen.getByRole('button', { name: 'Novo usuário' }));
    const form = within(screen.getByRole('form', { name: 'Novo usuário' }));
    fireEvent.change(form.getByLabelText('Nome completo'), { target: { value: 'Maria Silva' } });
    fireEvent.change(form.getByLabelText('E-mail'), { target: { value: 'maria@x.com' } });
    fireEvent.change(form.getByLabelText('CRAS'), { target: { value: C1 } });
    fireEvent.click(screen.getByRole('button', { name: 'Criar usuário' }));

    const dialogo = await screen.findByRole('alertdialog', { name: /senha provisória/i });
    expect(dialogo.getAttribute('aria-modal')).toBe('true');
    expect(within(dialogo).getByText(SENHA)).toBeTruthy();
    expect(dialogo.textContent).toMatch('ela não será exibida de novo');
    expect(dialogo.textContent).toMatch('Entregue-a pessoalmente');
    const copiar = within(dialogo).getByRole('button', { name: 'Copiar senha' });
    expect(document.activeElement).toBe(copiar);

    fireEvent.click(copiar);
    await waitFor(() => expect(m.writeText).toHaveBeenCalledWith(SENHA));
    expect(within(dialogo).getByRole('status').textContent).toMatch('Senha copiada');
    expect(m.listarPerfis).toHaveBeenCalledTimes(2);

    fireEvent.click(within(dialogo).getByRole('button', { name: 'Já anotei, fechar' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.queryByText(SENHA)).toBeNull();
    expect(localStorage.length === 0 || !Object.values(localStorage).some((v) => String(v).includes(SENHA))).toBe(true);
  });

  it('copiar sem permissão de área de transferência avisa e seleciona a senha', async () => {
    m.writeText.mockRejectedValue(new Error('negado'));
    m.invoke.mockResolvedValue({ data: { senha_provisoria: SENHA }, error: null });
    render(<Administracao />);
    await screen.findByRole('heading', { name: 'Bruna' });
    fireEvent.click(within(cartao('Bruna')).getByRole('button', { name: 'Gerar nova senha provisória' }));
    fireEvent.click(screen.getByRole('button', { name: 'Gerar nova senha' }));
    const dialogo = await screen.findByRole('alertdialog', { name: 'Nova senha provisória' });
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Copiar senha' }));
    expect((await within(dialogo).findByText(/Não foi possível copiar automaticamente/)).textContent).toBeTruthy();
  });

  it('"Gerar nova senha provisória" só em perfis ativos e não para si mesmo', async () => {
    render(<Administracao />);
    await screen.findByRole('heading', { name: 'Bruna' });
    expect(within(cartao('Bruna')).queryByRole('button', { name: 'Gerar nova senha provisória' })).toBeTruthy();
    expect(within(cartao('Carlos')).queryByRole('button', { name: 'Gerar nova senha provisória' })).toBeNull();
    expect(within(cartao('Admin')).queryByRole('button', { name: 'Gerar nova senha provisória' })).toBeNull();
  });

  it('redefinição: confirma explicando o encerramento das sessões; Cancelar não chama a função', async () => {
    render(<Administracao />);
    await screen.findByRole('heading', { name: 'Bruna' });
    fireEvent.click(within(cartao('Bruna')).getByRole('button', { name: 'Gerar nova senha provisória' }));
    const conf = screen.getByRole('alertdialog', { name: 'Gerar nova senha provisória?' });
    expect(conf.textContent).toMatch('todas as sessões abertas dessa pessoa serão encerradas');
    expect(document.activeElement).toBe(within(conf).getByRole('button', { name: 'Cancelar' }));
    fireEvent.keyDown(conf, { key: 'Escape' });
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(m.invoke).not.toHaveBeenCalled();
  });

  it('redefinição: chama a função com user_id e mostra a nova senha uma vez', async () => {
    m.invoke.mockResolvedValue({ data: { senha_provisoria: SENHA, sessoes_encerradas: true }, error: null });
    render(<Administracao />);
    await screen.findByRole('heading', { name: 'Bruna' });
    fireEvent.click(within(cartao('Bruna')).getByRole('button', { name: 'Gerar nova senha provisória' }));
    fireEvent.click(screen.getByRole('button', { name: 'Gerar nova senha' }));
    const dialogo = await screen.findByRole('alertdialog', { name: 'Nova senha provisória' });
    expect(m.invoke).toHaveBeenCalledWith('admin-usuarios', { body: { acao: 'redefinir_senha', user_id: 'u2' } });
    expect(within(dialogo).getByText(SENHA)).toBeTruthy();
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Já anotei, fechar' }));
    expect(screen.queryByText(SENHA)).toBeNull();
  });

  it('redefinição com erro mostra a mensagem {erro} da função', async () => {
    m.invoke.mockResolvedValue({
      data: null,
      error: { context: { status: 403, json: async () => ({ erro: 'Somente administradores ativos podem gerenciar usuários.' }) } },
    });
    render(<Administracao />);
    await screen.findByRole('heading', { name: 'Bruna' });
    fireEvent.click(within(cartao('Bruna')).getByRole('button', { name: 'Gerar nova senha provisória' }));
    fireEvent.click(screen.getByRole('button', { name: 'Gerar nova senha' }));
    expect((await screen.findByRole('alert')).textContent).toMatch('Somente administradores ativos podem gerenciar usuários.');
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
});
