// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Perfil } from './lib/types';

// Estado de autenticação controlado pelo teste (sem Supabase real, sem rede).
const estado = vi.hoisted(() => ({
  configurado: true,
  auth: {} as Record<string, unknown>,
}));

vi.mock('./lib/supabase', () => ({
  get supabaseConfigurado() {
    return estado.configurado;
  },
  supabase: null,
  mensagemErro: (e: { message?: string }) => e?.message ?? 'erro',
}));
vi.mock('./lib/auth', () => ({
  AuthProvider: ({ children }: { children: unknown }) => children,
  useAuth: () => estado.auth,
  podeVerPainel: (p: Perfil | null) => p?.papel === 'coordenador' || p?.papel === 'admin',
  ehAdmin: (p: Perfil | null) => p?.papel === 'admin',
}));
vi.mock('./lib/dados', () => ({
  listarTipos: vi.fn(async () => []),
  salvarAtendimento: vi.fn(),
  contarCorrecoesPendentes: vi.fn(async () => 3),
  resumoDoDia: vi.fn(async () => ({ quantidade: 4, segundos: 3725 })),
  EVENTO_CORRECOES: 'teste:correcoes',
}));

import App from './App';

function perfil(p: Partial<Perfil>): Perfil {
  return { id: 'u1', nome: 'Fulana', email: 'f@x.com', cras_id: 'c1', papel: 'funcionario', ativo: true, created_at: '', ...p };
}
function logado(p: Perfil | null) {
  estado.auth = {
    carregando: false,
    session: { user: { id: 'u1', email: 'f@x.com' } },
    perfil: p,
    crasNome: p?.cras_id ? 'CRAS I' : null,
    erroPerfil: null,
    recuperacaoSenha: false,
    concluirRecuperacao: vi.fn(),
    recarregarPerfil: vi.fn(),
    sair: vi.fn(),
  };
}

beforeEach(() => {
  estado.configurado = true;
  window.location.hash = '';
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
});
afterEach(cleanup);

describe('App — roteamento por estado de acesso', () => {
  it('sem variáveis do Supabase mostra "Configuração ausente"', () => {
    estado.configurado = false;
    render(<App />);
    expect(screen.getByRole('heading', { name: 'Configuração ausente' })).toBeTruthy();
  });

  it('sem sessão vai para o login', () => {
    estado.auth = { carregando: false, session: null, perfil: null, recuperacaoSenha: false, erroPerfil: null };
    render(<App />);
    expect(screen.getByRole('heading', { name: 'Registro de Atendimentos' })).toBeTruthy();
    expect(screen.getByLabelText('E-mail')).toBeTruthy();
    expect(screen.getByLabelText('Senha')).toBeTruthy();
    expect(window.location.hash).toBe('#/login');
  });

  it('v5.1: trocar_senha=true bloqueia toda a navegação com "Defina sua nova senha"', async () => {
    window.location.hash = '#/admin';
    logado(perfil({ papel: 'admin', trocar_senha: true }));
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Defina sua nova senha' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Administração' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Novo atendimento' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Administração' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Sair' })).toBeTruthy();
  });

  it('v5.1: sem a coluna trocar_senha (banco pré-v5.1) o acesso segue normal', async () => {
    logado(perfil({}));
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Novo atendimento' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Defina sua nova senha' })).toBeNull();
  });

  it('carregando mostra indicador acessível', () => {
    estado.auth = { carregando: true };
    render(<App />);
    expect(screen.getByRole('status').textContent).toMatch(/Carregando/);
  });

  it('funcionário sem CRAS vê "Aguardando liberação"', () => {
    logado(perfil({ cras_id: null }));
    render(<App />);
    expect(screen.getByRole('heading', { name: 'Aguardando liberação' })).toBeTruthy();
  });

  it('perfil inativo vê "Acesso desativado"', () => {
    logado(perfil({ ativo: false }));
    render(<App />);
    expect(screen.getByRole('heading', { name: 'Acesso desativado' })).toBeTruthy();
  });

  it('funcionário liberado cai em Novo atendimento, sem Painel/Administração no menu', async () => {
    logado(perfil({}));
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Novo atendimento' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Painel' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Administração' })).toBeNull();
  });

  it('funcionário que digita #/admin é redirecionado para Novo atendimento', async () => {
    window.location.hash = '#/admin';
    logado(perfil({}));
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Novo atendimento' })).toBeTruthy();
  });

  it('coordenador vê o link do Painel, mas não o de Administração', async () => {
    logado(perfil({ papel: 'coordenador' }));
    render(<App />);
    expect(await screen.findByRole('link', { name: 'Painel' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Administração' })).toBeNull();
  });

  it('admin SEM CRAS não fica preso em "Aguardando liberação" (bug corrigido)', async () => {
    logado(perfil({ papel: 'admin', cras_id: null }));
    render(<App />);
    expect(await screen.findByRole('link', { name: 'Administração' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Aguardando liberação' })).toBeNull();
  });

  it('admin vê "Correções" com contador de pendentes', async () => {
    logado(perfil({ papel: 'admin' }));
    render(<App />);
    const link = await screen.findByRole('link', { name: /^Correções/ });
    await waitFor(() => expect(link.textContent).toBe('Correções 3 pendentes'));
  });

  it('funcionário vê "Minhas solicitações", mas não "Correções"', async () => {
    logado(perfil({}));
    render(<App />);
    expect(await screen.findByRole('link', { name: 'Minhas solicitações' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Correções/ })).toBeNull();
  });

  it('funcionário que digita a rota de edição (#/atendimento/x) volta para Novo atendimento', async () => {
    window.location.hash = '#/atendimento/abc';
    logado(perfil({}));
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Novo atendimento' })).toBeTruthy();
    expect(window.location.hash).toBe('#/novo');
  });

  it('coordenador que digita #/correcoes volta para Novo atendimento', async () => {
    window.location.hash = '#/correcoes';
    logado(perfil({ papel: 'coordenador' }));
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Novo atendimento' })).toBeTruthy();
  });

  it('botão de tema no cabeçalho alterna claro/escuro e salva a escolha', async () => {
    document.documentElement.dataset.tema = 'claro';
    localStorage.clear();
    logado(perfil({}));
    render(<App />);
    const botao = await screen.findByRole('button', { name: 'Ativar tema escuro' });
    fireEvent.click(botao);
    expect(document.documentElement.dataset.tema).toBe('escuro');
    expect(localStorage.getItem('apontamento:tema')).toBe('escuro');
    expect(screen.getByRole('button', { name: 'Ativar tema claro' })).toBeTruthy();
  });

  it('banner de saudação com primeiro nome, CRAS, data dd/mm/aaaa e anel com atendimentos do dia', async () => {
    logado(perfil({ nome: 'Fulana de Tal' }));
    render(<App />);
    expect(await screen.findByText(/^Olá, Fulana! (Bom dia|Boa tarde|Boa noite)$/)).toBeTruthy();
    expect(screen.getByText(/CRAS I · Hoje é \d{2}\/\d{2}\/\d{4}/)).toBeTruthy();
    expect(await screen.findByRole('img', { name: '4 atendimento(s) registrado(s) hoje' })).toBeTruthy();
    // Cartão de perfil (coluna direita): iniciais, ATIVO e tempo do dia.
    // Sem foto: iniciais na barra lateral e no cartão de perfil.
    expect(screen.getAllByText('FT').length).toBe(2);
    expect(screen.getByText('ATIVO')).toBeTruthy();
    expect(screen.getByText('01:02:05')).toBeTruthy();
    // Atalhos conforme o papel (funcionário não tem Painel).
    expect(screen.getByRole('link', { name: /Meus atendimentos Lista do dia/ })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Painel Totais/ })).toBeNull();
  });

  it('menu lateral: link ativo com aria-current e botão ☰ recolhe/expande', async () => {
    localStorage.clear();
    logado(perfil({}));
    render(<App />);
    const ativo = await screen.findByRole('link', { name: 'Novo atendimento' });
    expect(ativo.getAttribute('aria-current')).toBe('page');
    const botao = screen.getByRole('button', { name: 'Recolher menu' });
    expect(botao.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(botao);
    expect(screen.getByRole('button', { name: 'Expandir menu' }).getAttribute('aria-expanded')).toBe('false');
    expect(localStorage.getItem('apontamento:menu-recolhido')).toBe('1');
  });

  it('celular: ☰ abre a gaveta com foco no 1º item; Esc fecha e devolve o foco ao ☰', async () => {
    const original = window.matchMedia;
    window.matchMedia = ((q: string) => ({
      matches: q.includes('max-width'),
      media: q,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
    try {
      logado(perfil({}));
      const { container } = render(<App />);
      const botao = await screen.findByRole('button', { name: 'Abrir menu' });
      expect(botao.getAttribute('aria-expanded')).toBe('false');
      fireEvent.click(botao);
      expect(container.querySelector('.app')?.classList.contains('gaveta-aberta')).toBe(true);
      expect(screen.getByRole('button', { name: 'Fechar menu', expanded: true })).toBe(botao);
      expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Novo atendimento' }));
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(container.querySelector('.app')?.classList.contains('gaveta-aberta')).toBe(false);
      expect(document.activeElement).toBe(botao);
      expect(botao.getAttribute('aria-expanded')).toBe('false');
    } finally {
      window.matchMedia = original;
    }
  });

  it('P16: sem telefone ou @usuário mostra o aviso "Complete seu perfil" com link; some em Meu perfil', async () => {
    logado(perfil({ telefone: null, usuario: 'fulana', avatar_path: null }));
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Novo atendimento' })).toBeTruthy();
    expect(screen.getByText(/informe seu nome de usuário e telefone/)).toBeTruthy();
    const link = screen.getByRole('link', { name: 'Ir para Meu perfil' });
    expect(link.getAttribute('href')).toBe('#/perfil');
    fireEvent.click(link);
    expect(await screen.findByRole('heading', { name: 'Meu perfil' })).toBeTruthy();
    expect(screen.queryByText(/informe seu nome de usuário e telefone/)).toBeNull();
  });

  it('P16: perfil completo sem foto NÃO mostra o aviso (foto é opcional)', async () => {
    logado(perfil({ telefone: '88999999999', usuario: 'fulana', avatar_path: null }));
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Novo atendimento' })).toBeTruthy();
    expect(screen.queryByText(/Complete seu perfil/)).toBeNull();
  });

  it('crédito "Desenvolvido por Código Genial" na barra lateral e no login', async () => {
    logado(perfil({ telefone: '88999999999', usuario: 'fulana' }));
    const { unmount } = render(<App />);
    await screen.findByRole('heading', { name: 'Novo atendimento' });
    expect(screen.getByTitle('Desenvolvido por Código Genial').textContent).toMatch(/Desenvolvido por Código Genial/);
    unmount();
    estado.auth = { carregando: false, session: null, perfil: null, recuperacaoSenha: false, erroPerfil: null };
    render(<App />);
    expect(screen.getByText(/Desenvolvido por/).textContent).toBe('Desenvolvido por Código Genial');
  });
});
