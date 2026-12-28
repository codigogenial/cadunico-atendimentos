// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Perfil } from '../lib/types';

const m = vi.hoisted(() => ({
  updateUser: vi.fn(),
  rpc: vi.fn(),
  signOut: vi.fn(async () => ({ error: null })),
  marcar: vi.fn(),
  sair: vi.fn(),
}));

vi.mock('../lib/supabase', async (original) => ({
  ...(await original<typeof import('../lib/supabase')>()),
  supabase: { auth: { updateUser: m.updateUser, signOut: m.signOut }, rpc: m.rpc },
}));
vi.mock('../lib/auth', () => ({
  useAuth: () => ({
    session: { user: { id: 'u1', email: 'ana@x.com' } },
    perfil: { id: 'u1', nome: 'Ana', trocar_senha: true } as Perfil,
    sair: m.sair,
    marcarSenhaTrocada: m.marcar,
  }),
}));

import TrocarSenhaObrigatoria from './TrocarSenhaObrigatoria';

function preencher(senha: string, conf = senha) {
  fireEvent.change(screen.getByLabelText('Nova senha'), { target: { value: senha } });
  fireEvent.change(screen.getByLabelText('Confirmar nova senha'), { target: { value: conf } });
  fireEvent.click(screen.getByRole('button', { name: 'Salvar nova senha' }));
}

beforeEach(() => {
  vi.clearAllMocks();
  m.updateUser.mockResolvedValue({ data: {}, error: null });
  m.rpc.mockResolvedValue({ data: null, error: null });
});
afterEach(cleanup);

describe('Defina sua nova senha (v5.1)', () => {
  it('título recebe o foco e o indicador mostra os requisitos atendidos', () => {
    render(<TrocarSenhaObrigatoria />);
    const h = screen.getByRole('heading', { name: 'Defina sua nova senha' });
    expect(document.activeElement).toBe(h);
    fireEvent.change(screen.getByLabelText('Nova senha'), { target: { value: 'abcdefgh' } });
    const lista = screen.getByRole('list', { name: 'Requisitos da senha' });
    expect(lista.getAttribute('aria-live')).toBe('polite');
    expect(lista.textContent).toMatch(/Pelo menos 8 caracteres \(atendido\)/);
    expect(lista.textContent).toMatch(/Pelo menos um número \(pendente\)/);
  });

  it('valida mínimo, letra + número e confirmação antes de chamar o servidor', () => {
    render(<TrocarSenhaObrigatoria />);
    preencher('a1b2');
    expect(screen.getByRole('alert').textContent).toMatch('pelo menos 8 caracteres');
    preencher('somenteletras');
    expect(screen.getByRole('alert').textContent).toMatch('uma letra e um número');
    preencher('senha1234', 'senha12345');
    expect(screen.getByRole('alert').textContent).toMatch('confirmação não confere');
    expect(m.updateUser).not.toHaveBeenCalled();
  });

  it('erro do updateUser (mesma senha) aparece em português e não chama a RPC', async () => {
    m.updateUser.mockResolvedValue({ data: null, error: { message: 'New password should be different from the old password.', code: 'same_password' } });
    render(<TrocarSenhaObrigatoria />);
    preencher('nova1234');
    expect((await screen.findByRole('alert')).textContent).toMatch('A nova senha deve ser diferente da atual.');
    expect(m.rpc).not.toHaveBeenCalled();
    expect(m.marcar).not.toHaveBeenCalled();
  });

  it('erro da RPC mostra a mensagem e permite concluir sem repetir a troca', async () => {
    m.rpc.mockResolvedValueOnce({ data: null, error: { code: 'P0001', message: 'Defina uma nova senha antes de continuar.' } });
    render(<TrocarSenhaObrigatoria />);
    preencher('nova1234');
    expect((await screen.findByRole('alert')).textContent).toMatch('Defina uma nova senha antes de continuar.');
    expect(m.marcar).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Tentar concluir novamente' }));
    await waitFor(() => expect(m.marcar).toHaveBeenCalledTimes(1));
    expect(m.updateUser).toHaveBeenCalledTimes(1);
    expect(m.rpc).toHaveBeenCalledTimes(2);
  });

  it('sucesso: updateUser({password}) → rpc("senha_trocada") → libera o perfil em memória', async () => {
    render(<TrocarSenhaObrigatoria />);
    preencher('Nova1234');
    await waitFor(() => expect(m.marcar).toHaveBeenCalledTimes(1));
    expect(m.updateUser).toHaveBeenCalledWith({ password: 'Nova1234' });
    expect(m.rpc).toHaveBeenCalledWith('senha_trocada');
    expect(m.updateUser.mock.invocationCallOrder[0]).toBeLessThan(m.rpc.mock.invocationCallOrder[0]);
  });

  it('botão Sair disponível', () => {
    render(<TrocarSenhaObrigatoria />);
    fireEvent.click(screen.getByRole('button', { name: 'Sair' }));
    expect(m.sair).toHaveBeenCalled();
  });
});
