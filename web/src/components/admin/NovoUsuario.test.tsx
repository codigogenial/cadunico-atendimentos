// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Cras } from '../../lib/types';

const m = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('../../lib/supabase', () => ({
  supabase: { functions: { invoke: m.invoke } },
  mensagemErro: (e: { message?: string }) => e?.message ?? 'erro',
}));

import NovoUsuario from './NovoUsuario';
import { MSG_NAO_ATIVADO, redefinirSenhaProvisoria, validarNovoUsuario } from '../../lib/adminUsuarios';

const C1 = '11111111-1111-4111-8111-111111111111';
const C2 = '22222222-2222-4222-8222-222222222222';
const CRAS: Cras[] = [
  { id: C1, nome: 'CRAS I', ativo: true, created_at: '' },
  { id: C2, nome: 'CRAS Fechado', ativo: false, created_at: '' },
];
const erroHttp = (status: number, corpo: unknown) => ({
  name: 'FunctionsHttpError',
  context: { status, json: async () => corpo },
});

function abrir() {
  const onCriado = vi.fn();
  render(<NovoUsuario cras={CRAS} onCriado={onCriado} onCancelar={vi.fn()} />);
  return onCriado;
}
const digitar = (rotulo: string | RegExp, valor: string) => fireEvent.change(screen.getByLabelText(rotulo), { target: { value: valor } });
const criar = () => fireEvent.click(screen.getByRole('button', { name: 'Criar usuário' }));

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe('Novo usuário — validação (espelha a Edge Function)', () => {
  it('campos obrigatórios: mostra erros por campo, foca o primeiro e não chama a função', () => {
    abrir();
    expect(document.activeElement).toBe(screen.getByLabelText('Nome completo'));
    criar();
    expect(screen.getByText('Informe o nome.')).toBeTruthy();
    expect(screen.getByText('Informe o e-mail.')).toBeTruthy();
    expect(screen.getByText('Informe o CRAS do usuário.')).toBeTruthy();
    expect(screen.getByLabelText('Nome completo').getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(screen.getByLabelText('Nome completo'));
    expect(screen.getByRole('alert').textContent).toMatch('Corrija os campos destacados.');
    expect(m.invoke).not.toHaveBeenCalled();
  });

  it('telefone incompleto, nome de usuário curto e e-mail inválido', () => {
    abrir();
    digitar('Nome completo', 'Maria Silva');
    digitar('E-mail', 'maria@');
    digitar('Telefone (opcional)', '889999');
    digitar('Nome de usuário (opcional)', 'Ab');
    criar();
    expect(screen.getByText('E-mail inválido.')).toBeTruthy();
    expect(screen.getByText(/Telefone incompleto/)).toBeTruthy();
    expect(screen.getByText(/pelo menos 3 caracteres/)).toBeTruthy();
    expect(m.invoke).not.toHaveBeenCalled();
  });

  it('só CRAS ativos aparecem; admin pode ficar sem CRAS', () => {
    abrir();
    const sel = screen.getByLabelText('CRAS') as HTMLSelectElement;
    expect([...sel.options].map((o) => o.textContent)).toEqual(['— escolha o CRAS —', 'CRAS I']);
    const base = { nome: 'Ana Admin', email: 'a@x.com', telefone: '', usuario: '', cras_id: '' };
    expect(validarNovoUsuario({ ...base, papel: 'admin' }, CRAS).ok).toBe(true);
    expect(validarNovoUsuario({ ...base, papel: 'funcionario', cras_id: C2 }, CRAS)).toMatchObject({ ok: false, erros: { cras_id: 'CRAS inexistente ou inativo.' } });
    expect(validarNovoUsuario({ ...base, nome: 'Al', papel: 'admin' }, CRAS)).toMatchObject({ ok: false, erros: { nome: 'O nome deve ter de 3 a 120 caracteres.' } });
  });
});

describe('Novo usuário — envio', () => {
  function preencherValido() {
    digitar('Nome completo', '  Maria   Silva ');
    digitar('E-mail', 'Maria@X.com');
    digitar('Telefone (opcional)', '88999998888');
    digitar('Nome de usuário (opcional)', 'maria.silva');
    digitar('CRAS', C1);
  }

  it('sucesso: envia o corpo do contrato e entrega a senha a quem chamou', async () => {
    m.invoke.mockResolvedValue({ data: { id: 'novo', senha_provisoria: 'Kp7#xYz2Qw9m' }, error: null });
    const onCriado = abrir();
    preencherValido();
    criar();
    await waitFor(() => expect(onCriado).toHaveBeenCalledWith('Maria Silva', 'Kp7#xYz2Qw9m'));
    expect(m.invoke).toHaveBeenCalledWith('admin-usuarios', {
      body: { acao: 'criar', nome: 'Maria Silva', email: 'maria@x.com', telefone: '88999998888', usuario: 'maria.silva', papel: 'funcionario', cras_id: C1 },
    });
  });

  it('409: mostra a mensagem {erro} da função e mantém o formulário', async () => {
    m.invoke.mockResolvedValue({ data: null, error: erroHttp(409, { erro: 'Já existe um usuário com este e-mail.' }) });
    const onCriado = abrir();
    preencherValido();
    criar();
    expect((await screen.findByRole('alert')).textContent).toMatch('Já existe um usuário com este e-mail.');
    expect(onCriado).not.toHaveBeenCalled();
    expect((screen.getByLabelText('Nome completo') as HTMLInputElement).value).toBe('  Maria   Silva ');
  });

  it('função não publicada (erro de rede) mostra o aviso de ativação sem quebrar', async () => {
    m.invoke.mockResolvedValue({ data: null, error: { name: 'FunctionsFetchError', context: new Error('Failed to fetch') } });
    abrir();
    preencherValido();
    criar();
    expect((await screen.findByRole('alert')).textContent).toContain(MSG_NAO_ATIVADO);
  });

  it('404 do gateway sem {erro} = não ativada; 404/403 com {erro} mostram a mensagem da função', async () => {
    m.invoke.mockResolvedValueOnce({ data: null, error: erroHttp(404, { code: 'NOT_FOUND', message: 'Requested function was not found' }) });
    expect(await redefinirSenhaProvisoria('u2')).toEqual({ ok: false, erro: MSG_NAO_ATIVADO });
    m.invoke.mockResolvedValueOnce({ data: null, error: erroHttp(404, { erro: 'Usuário não encontrado.' }) });
    expect(await redefinirSenhaProvisoria('u2')).toEqual({ ok: false, erro: 'Usuário não encontrado.' });
    m.invoke.mockResolvedValueOnce({ data: null, error: erroHttp(403, { erro: 'Defina sua nova senha antes de gerenciar usuários.' }) });
    expect(await redefinirSenhaProvisoria('u2')).toEqual({ ok: false, erro: 'Defina sua nova senha antes de gerenciar usuários.' });
  });
});
