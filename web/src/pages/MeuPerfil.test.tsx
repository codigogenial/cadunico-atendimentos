// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Perfil } from '../lib/types';

const m = vi.hoisted(() => ({
  perfil: null as unknown as Perfil,
  recarregar: vi.fn(),
  update: vi.fn(),
  eq: vi.fn(),
  upload: vi.fn(),
  remove: vi.fn(),
  signed: vi.fn(),
  erroUpdate: null as unknown,
}));

vi.mock('../lib/auth', () => ({
  useAuth: () => ({ perfil: m.perfil, session: { user: { id: 'u1', email: 'ana@x.com' } }, crasNome: 'CRAS I', recarregarPerfil: m.recarregar }),
}));
vi.mock('../lib/supabase', () => ({
  supabase: {
    from: (tabela: string) => ({
      update: (campos: unknown) => {
        m.update(tabela, campos);
        return { eq: async (col: string, val: string) => (m.eq(col, val), { error: m.erroUpdate }) };
      },
    }),
    storage: {
      from: (bucket: string) => ({
        upload: async (...a: unknown[]) => (m.upload(bucket, ...a), { data: {}, error: null }),
        remove: async (...a: unknown[]) => (m.remove(bucket, ...a), { data: [], error: null }),
        createSignedUrl: async (...a: unknown[]) => (m.signed(bucket, ...a), { data: { signedUrl: 'https://p.supabase.co/storage/v1/object/sign/avatares/u1/avatar.jpg?token=t' }, error: null }),
      }),
    },
  },
  mensagemErro: (e: { message?: string }) => e?.message ?? 'erro',
}));
vi.mock('../lib/avatar', async (original) => {
  const real = await original<typeof import('../lib/avatar')>();
  // jsdom não tem createImageBitmap/canvas: a redução é testada em lib pura (recorteCentral).
  return { ...real, prepararAvatar: vi.fn(async () => new Blob(['x'], { type: 'image/jpeg' })) };
});

import MeuPerfil from './MeuPerfil';
import Avatar from '../components/Avatar';
import { limparCacheAvatares } from '../lib/avatar';

function perfil(p: Partial<Perfil> = {}): Perfil {
  return { id: 'u1', nome: 'Ana Souza', email: 'ana@x.com', cras_id: 'c1', papel: 'funcionario', ativo: true, created_at: '', telefone: null, usuario: null, avatar_path: null, ...p };
}

beforeEach(() => {
  m.perfil = perfil();
  m.erroUpdate = null;
  for (const f of [m.recarregar, m.update, m.eq, m.upload, m.remove, m.signed]) f.mockReset();
  limparCacheAvatares();
  URL.createObjectURL = vi.fn(() => 'blob:previa');
  URL.revokeObjectURL = vi.fn();
});
afterEach(cleanup);

describe('Meu perfil', () => {
  it('mostra e-mail somente leitura, valida e salva nome, @usuario (minúsculo) e telefone só dígitos', async () => {
    const user = userEvent.setup();
    render(<MeuPerfil />);
    const email = screen.getByLabelText('E-mail') as HTMLInputElement;
    expect(email.value).toBe('ana@x.com');
    expect(email.readOnly).toBe(true);
    // Sem foto: iniciais.
    expect(screen.getByRole('img', { name: 'Iniciais de Ana Souza' }).textContent).toBe('AS');

    await user.click(screen.getByRole('button', { name: 'Salvar perfil' }));
    expect(screen.getByText('Escolha um nome de usuário.')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText(/^Nome de usuário/));
    expect(m.update).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText(/^Nome de usuário/), 'Ana.Souza');
    expect((screen.getByLabelText(/^Nome de usuário/) as HTMLInputElement).value).toBe('ana.souza');
    await user.type(screen.getByLabelText(/^Telefone/), '88999991234');
    expect((screen.getByLabelText(/^Telefone/) as HTMLInputElement).value).toBe('(88) 99999-1234');
    await user.click(screen.getByRole('button', { name: 'Salvar perfil' }));
    await waitFor(() => expect(m.update).toHaveBeenCalled());
    expect(m.update).toHaveBeenCalledWith('perfis', { nome: 'Ana Souza', usuario: 'ana.souza', telefone: '88999991234' });
    expect(m.eq).toHaveBeenCalledWith('id', 'u1');
    expect(await screen.findByText('Perfil atualizado.')).toBeTruthy();
    expect(m.recarregar).toHaveBeenCalled();
  });

  it('nome de usuário duplicado: mensagem amigável no campo', async () => {
    const user = userEvent.setup();
    m.perfil = perfil({ usuario: 'ana', telefone: '8836661234' });
    m.erroUpdate = { code: 'P0001', message: 'Este nome de usuário já está em uso.' };
    render(<MeuPerfil />);
    expect((screen.getByLabelText(/^Telefone/) as HTMLInputElement).value).toBe('(88) 3666-1234');
    await user.click(screen.getByRole('button', { name: 'Salvar perfil' }));
    expect((await screen.findAllByText('Este nome de usuário já está em uso. Escolha outro.')).length).toBe(2);
    expect(screen.getByLabelText(/^Nome de usuário/).getAttribute('aria-invalid')).toBe('true');
  });

  it('foto: prévia, upload em avatares/<uid>/avatar.jpg (upsert, JPEG) e grava avatar_path', async () => {
    const user = userEvent.setup();
    render(<MeuPerfil />);
    const arquivo = new File(['abc'], 'foto.png', { type: 'image/png' });
    await user.upload(screen.getByLabelText(/^Escolher foto/), arquivo);
    expect(await screen.findByRole('img', { name: 'Prévia da nova foto' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Usar esta foto' }));
    await waitFor(() => expect(m.upload).toHaveBeenCalled());
    const [bucket, caminho, blob, opcoes] = m.upload.mock.calls[0];
    expect(bucket).toBe('avatares');
    expect(caminho).toBe('u1/avatar.jpg');
    expect((blob as Blob).type).toBe('image/jpeg');
    expect(opcoes).toMatchObject({ upsert: true, contentType: 'image/jpeg' });
    await waitFor(() => expect(m.update).toHaveBeenCalledWith('perfis', { avatar_path: 'u1/avatar.jpg' }));
    expect(await screen.findByText('Foto atualizada.')).toBeTruthy();
  });

  it('remover foto apaga do Storage e zera avatar_path', async () => {
    const user = userEvent.setup();
    m.perfil = perfil({ avatar_path: 'u1/avatar.jpg' });
    vi.spyOn(window, 'confirm').mockReturnValueOnce(true);
    render(<MeuPerfil />);
    expect(await screen.findByRole('img', { name: 'Foto de Ana Souza' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /^Remover foto/ }));
    await waitFor(() => expect(m.remove).toHaveBeenCalledWith('avatares', ['u1/avatar.jpg']));
    await waitFor(() => expect(m.update).toHaveBeenCalledWith('perfis', { avatar_path: null }));
  });
});

describe('Meu perfil — acessibilidade e telefone (v3)', () => {
  it('seletor de foto é alcançável pelo teclado e tem nome com o dono da foto', async () => {
    const user = userEvent.setup();
    render(<MeuPerfil />);
    const arquivo = screen.getByLabelText('Escolher foto de Ana Souza') as HTMLInputElement;
    expect(arquivo.type).toBe('file');
    expect(arquivo.accept).toBe('image/jpeg,image/png,image/webp');
    // Tab a partir do início chega ao input de arquivo (não é display:none).
    for (let i = 0; i < 10 && document.activeElement !== arquivo; i++) await user.tab();
    expect(document.activeElement).toBe(arquivo);
  });

  it('telefone obrigatório: vazio, incompleto e DDD com 0 são recusados sem chamar o servidor', async () => {
    const user = userEvent.setup();
    m.perfil = perfil({ usuario: 'ana' });
    render(<MeuPerfil />);
    const tel = screen.getByLabelText(/^Telefone/);
    await user.click(screen.getByRole('button', { name: 'Salvar perfil' }));
    expect(screen.getByText('Informe seu telefone com DDD.')).toBeTruthy();
    expect(document.activeElement).toBe(tel);
    await user.type(tel, 'a88 9999');
    expect((tel as HTMLInputElement).value).toBe('(88) 9999');
    await user.click(screen.getByRole('button', { name: 'Salvar perfil' }));
    expect(screen.getByText(/Telefone incompleto/)).toBeTruthy();
    await user.clear(tel);
    await user.type(tel, '0899999123');
    await user.click(screen.getByRole('button', { name: 'Salvar perfil' }));
    expect(screen.getByText('DDD inválido: não pode começar com 0.')).toBeTruthy();
    expect(m.update).not.toHaveBeenCalled();
  });
});

describe('Avatar', () => {
  it('sem foto: iniciais; decorativo fica oculto para leitores de tela', () => {
    const { container } = render(<Avatar nome="Maria da Silva" decorativo />);
    const el = container.querySelector('.avatar') as HTMLElement;
    expect(el.textContent).toBe('MS');
    expect(el.getAttribute('aria-hidden')).toBe('true');
    expect(m.signed).not.toHaveBeenCalled();
  });

  it('com foto: URL assinada (~1 h) com cache por caminho; erro ao carregar volta às iniciais', async () => {
    render(<Avatar nome="Ana Souza" path="u1/avatar.jpg" />);
    const img = (await screen.findByRole('img', { name: 'Foto de Ana Souza' })) as HTMLImageElement;
    expect(img.src).toMatch(/^https:\/\/p\.supabase\.co\/storage\/v1\/object\/sign\//);
    expect(m.signed).toHaveBeenCalledWith('avatares', 'u1/avatar.jpg', 3600);
    cleanup();
    render(<Avatar nome="Ana Souza" path="u1/avatar.jpg" />);
    const img2 = await screen.findByRole('img', { name: 'Foto de Ana Souza' });
    expect(m.signed).toHaveBeenCalledTimes(1); // veio do cache
    fireEvent.error(img2);
    expect(await screen.findByRole('img', { name: 'Iniciais de Ana Souza' })).toBeTruthy();
  });

  it('dica sutil de foto só aparece sem foto', () => {
    const { unmount } = render(<MeuPerfil />);
    expect(screen.getByText('Adicione uma foto para facilitar a identificação.')).toBeTruthy();
    unmount();
    m.perfil = perfil({ avatar_path: 'u1/avatar.jpg' });
    render(<MeuPerfil />);
    expect(screen.queryByText('Adicione uma foto para facilitar a identificação.')).toBeNull();
  });
});
