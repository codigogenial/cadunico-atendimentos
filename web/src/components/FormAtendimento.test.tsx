// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AtendimentoDetalhado, TipoAtendimento } from '../lib/types';
import { hojeISO, isoParaBR } from '../lib/datas';

// Nenhuma chamada de rede: a camada de dados é substituída por mocks.
const mocks = vi.hoisted(() => ({
  listarTipos: vi.fn(),
  salvarAtendimento: vi.fn(),
}));
vi.mock('../lib/dados', () => ({
  listarTipos: mocks.listarTipos,
  salvarAtendimento: mocks.salvarAtendimento,
}));

import FormAtendimento from './FormAtendimento';

const TIPOS: TipoAtendimento[] = [
  { id: 1, grupo: 'INCLUSÃO', descricao: 'INCLUSÃO - FAMÍLIA DE BAIXA RENDA', ordem: 10, ativo: true },
  { id: 2, grupo: 'VISITAS', descricao: 'VISITAS - VISITAS REALIZADAS', ordem: 530, ativo: true },
];
const NIS_VALIDO = '12345678900';

beforeEach(() => {
  mocks.listarTipos.mockReset().mockResolvedValue(TIPOS);
  mocks.salvarAtendimento.mockReset().mockResolvedValue('id-novo');
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  localStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-28T13:00:00Z'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** Avança o relógio (Date) sem mexer nos timers do userEvent. */
function avancar(ms: number) {
  vi.setSystemTime(new Date(Date.now() + ms));
}

async function renderNovo(onSalvo = vi.fn()) {
  render(<FormAtendimento inicial={null} onSalvo={onSalvo} usuarioId="u1" />);
  await screen.findByLabelText(/Nome do responsável familiar/);
  return onSalvo;
}

describe('FormAtendimento — renderização e acessibilidade', () => {
  it('mostra carregamento enquanto busca os tipos', () => {
    mocks.listarTipos.mockReturnValue(new Promise(() => {}));
    render(<FormAtendimento inicial={null} onSalvo={vi.fn()} />);
    expect(screen.getByRole('status').textContent).toMatch(/Carregando tipos/);
  });

  it('todos os campos têm label associada e a data padrão é hoje', async () => {
    await renderNovo();
    const rotulos = [
      [/^Data/, 'campo-data'],
      [/^NIS/, 'campo-nis'],
      ['Código familiar', 'campo-codigo_familiar'],
      [/Nome do responsável familiar/, 'campo-nome_rf'],
      [/^Endereço/, 'campo-endereco'],
      ['Referência para localização', 'campo-referencia'],
      ['Contato', 'campo-contato'],
      ['Observações', 'campo-observacoes'],
      [/^Ações realizadas/, 'campo-acoes_realizadas'],
    ] as const;
    for (const [rotulo, id] of rotulos) expect(screen.getByLabelText(rotulo).id).toBe(id);
    expect((screen.getByLabelText(/^Data/) as HTMLInputElement).value).toBe(isoParaBR(hojeISO()));
    expect(screen.getByLabelText(/^Data/).getAttribute('type')).toBe('text');
    expect(screen.getByLabelText(/^Data/).getAttribute('inputmode')).toBe('numeric');

    // Nenhum controle de formulário sem nome acessível.
    for (const el of document.querySelectorAll('input, textarea, select')) {
      const c = el as HTMLInputElement;
      const temRotulo = (c.labels?.length ?? 0) > 0 || c.getAttribute('aria-label') || c.getAttribute('aria-labelledby');
      expect(temRotulo, `controle sem rótulo: ${c.outerHTML}`).toBeTruthy();
    }
    expect(screen.getByRole('button', { name: 'Salvar' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Salvar e novo' })).toBeTruthy();
  });

  it('NIS e código familiar aceitam só dígitos (máx. 11)', async () => {
    const user = userEvent.setup();
    await renderNovo();
    const nis = screen.getByLabelText(/^NIS/) as HTMLInputElement;
    await user.type(nis, '123.456.789-00999');
    expect(nis.value).toBe('12345678900');
    const cod = screen.getByLabelText('Código familiar') as HTMLInputElement;
    await user.type(cod, 'ab12-3');
    expect(cod.value).toBe('123');
  });
});

describe('FormAtendimento — validação exibida', () => {
  it('formulário vazio: mostra erros, marca aria-invalid, foca o 1º campo inválido e não salva', async () => {
    const user = userEvent.setup();
    await renderNovo();
    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    expect(screen.getByRole('alert').textContent).toMatch(/Corrija os campos destacados/);
    expect(screen.getByText('Informe o nome do responsável familiar.')).toBeTruthy();
    expect(screen.getByText('Selecione pelo menos um tipo de atendimento.')).toBeTruthy();
    expect(screen.getByText('Informe o NIS (11 dígitos).')).toBeTruthy();
    expect(screen.getByText('Informe o endereço.')).toBeTruthy();
    expect(screen.getByText('Descreva as ações realizadas.')).toBeTruthy();
    const nome = screen.getByLabelText(/Nome do responsável familiar/);
    expect(nome.getAttribute('aria-invalid')).toBe('true');
    expect(nome.getAttribute('aria-describedby')).toBe('erro-nome_rf');
    for (const rotulo of [/^Endereço/, /^Ações realizadas/]) {
      expect(screen.getByLabelText(rotulo).getAttribute('aria-invalid')).toBe('true');
      expect(screen.getByLabelText(rotulo).hasAttribute('required')).toBe(true);
    }
    // Foco no primeiro inválido (a data já vem preenchida com hoje): o NIS.
    expect(document.activeElement).toBe(screen.getByLabelText(/^NIS/));
    expect(mocks.salvarAtendimento).not.toHaveBeenCalled();
  });

  it('NIS inválido e data futura são exibidos', async () => {
    const user = userEvent.setup();
    await renderNovo();
    await user.clear(screen.getByLabelText(/^Data/));
    await user.type(screen.getByLabelText(/^Data/), '01012999');
    await user.type(screen.getByLabelText(/^NIS/), '12345678901');
    await user.type(screen.getByLabelText(/Nome do responsável familiar/), 'Maria');
    await user.click(screen.getByRole('checkbox', { name: 'VISITAS - VISITAS REALIZADAS' }));
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(screen.getByText('A data não pode ser futura.')).toBeTruthy();
    expect(screen.getByText(/NIS inválido/)).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText(/^Data/));
    expect(mocks.salvarAtendimento).not.toHaveBeenCalled();
  });

  it('erro some ao corrigir o campo', async () => {
    const user = userEvent.setup();
    await renderNovo();
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    await user.type(screen.getByLabelText(/Nome do responsável familiar/), 'A');
    expect(screen.queryByText('Informe o nome do responsável familiar.')).toBeNull();
    await user.click(screen.getByRole('checkbox', { name: 'VISITAS - VISITAS REALIZADAS' }));
    expect(screen.queryByText('Selecione pelo menos um tipo de atendimento.')).toBeNull();
  });
});

describe('FormAtendimento — salvar', () => {
  async function preencher(user: ReturnType<typeof userEvent.setup>) {
    await user.type(screen.getByLabelText(/^NIS/), NIS_VALIDO);
    await user.type(screen.getByLabelText(/Nome do responsável familiar/), '  Maria José  ');
    await user.type(screen.getByLabelText(/^Endereço/), ' Rua B, 10 ');
    await user.type(screen.getByLabelText('Observações'), '   ');
    await user.type(screen.getByLabelText(/^Ações realizadas/), 'Orientação');
    await user.click(screen.getByRole('checkbox', { name: 'INCLUSÃO - FAMÍLIA DE BAIXA RENDA' }));
    await user.click(screen.getByRole('button', { name: 'Iniciar' }));
    avancar(65_000);
  }

  it('Salvar envia campos normalizados (trim, vazio → null) sem funcionario_id/cras_id', async () => {
    const user = userEvent.setup();
    const onSalvo = await renderNovo();
    await preencher(user);
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(onSalvo).toHaveBeenCalledWith('id-novo', false));
    const [campos, tipos, id, anteriores] = mocks.salvarAtendimento.mock.calls[0];
    expect(campos).toEqual({
      data: hojeISO(),
      nis: NIS_VALIDO,
      codigo_familiar: null,
      nome_rf: 'Maria José',
      endereco: 'Rua B, 10',
      referencia: null,
      contato: null,
      observacoes: null,
      acoes_realizadas: 'Orientação',
      inicio_em: '2026-12-28T13:00:00.000Z',
      duracao_segundos: 65,
    });
    expect(campos).not.toHaveProperty('funcionario_id');
    expect(campos).not.toHaveProperty('cras_id');
    expect(tipos).toEqual([1]);
    expect(id).toBeNull();
    expect(anteriores).toEqual([]);
  });

  it('Salvar e novo limpa o formulário, mantém a data e avisa sucesso', async () => {
    const user = userEvent.setup();
    const onSalvo = await renderNovo();
    await preencher(user);
    await user.click(screen.getByRole('button', { name: 'Salvar e novo' }));
    await waitFor(() => expect(onSalvo).toHaveBeenCalledWith('id-novo', true));
    expect(screen.getByRole('status').textContent).toMatch(/Atendimento salvo/);
    expect((screen.getByLabelText(/Nome do responsável familiar/) as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText(/^NIS/) as HTMLInputElement).value).toBe('');
    expect((screen.getByRole('checkbox', { name: 'INCLUSÃO - FAMÍLIA DE BAIXA RENDA' }) as HTMLInputElement).checked).toBe(false);
    expect((screen.getByLabelText(/^Data/) as HTMLInputElement).value).toBe(isoParaBR(hojeISO()));
    // Cronômetro zerado e pronto para iniciar.
    expect(screen.getByRole('timer').textContent).toBe('00:00:00');
    expect(screen.getByRole('button', { name: 'Iniciar' })).toBeTruthy();
    expect(localStorage.getItem('apontamento:cronometro:v1:u1')).toBeNull();
    expect(document.activeElement).toBe(screen.getByLabelText(/^Data/));
  });

  it('erro do servidor é exibido em português e o botão volta a ficar habilitado', async () => {
    const user = userEvent.setup();
    mocks.salvarAtendimento.mockRejectedValue({ code: '42501', message: 'new row violates row-level security policy' });
    const onSalvo = await renderNovo();
    await preencher(user);
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Não foi possível salvar. Você não tem permissão/);
    expect(onSalvo).not.toHaveBeenCalled();
    expect((screen.getByRole('button', { name: 'Salvar' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('falha parcial (tipos): próximo Salvar reaproveita o id já gravado', async () => {
    const user = userEvent.setup();
    mocks.salvarAtendimento.mockRejectedValueOnce(Object.assign(new Error('Failed to fetch'), { atendimentoId: 'id-parcial' }));
    const onSalvo = await renderNovo();
    await preencher(user);
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/foi gravado, mas houve erro ao gravar os tipos/);
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(onSalvo).toHaveBeenCalled());
    expect(mocks.salvarAtendimento.mock.calls[1][2]).toBe('id-parcial');
  });

  it('falha ao carregar tipos mostra erro com "Tentar novamente" (e não fica preso em Carregando)', async () => {
    const user = userEvent.setup();
    mocks.listarTipos.mockRejectedValueOnce(new Error('Failed to fetch'));
    render(<FormAtendimento inicial={null} onSalvo={vi.fn()} />);
    expect((await screen.findByRole('alert')).textContent).toMatch(/Não foi possível carregar os tipos/);
    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByRole('checkbox', { name: 'INCLUSÃO - FAMÍLIA DE BAIXA RENDA' })).toBeTruthy();
    expect(mocks.listarTipos).toHaveBeenCalledTimes(2);
  });
});

describe('FormAtendimento — edição', () => {
  const existente: AtendimentoDetalhado = {
    id: 'a1',
    data: hojeISO(),
    funcionario_id: 'f1',
    cras_id: 'c1',
    nis: NIS_VALIDO,
    codigo_familiar: '123',
    nome_rf: 'João',
    endereco: 'Rua A',
    referencia: null,
    contato: null,
    observacoes: null,
    acoes_realizadas: 'Orientação',
    inicio_em: null,
    fim_em: null,
    duracao_segundos: null,
    created_at: '2026-12-28T12:00:00Z',
    updated_at: '2026-12-28T12:00:00Z',
    atendimento_tipos: [
      { tipo_id: 1, tipos_atendimento: { descricao: 'INCLUSÃO - FAMÍLIA DE BAIXA RENDA', grupo: 'INCLUSÃO' } },
      { tipo_id: 77, tipos_atendimento: { descricao: 'TIPO DESATIVADO', grupo: 'ANTIGOS' } },
    ],
  };

  it('preenche os valores, mantém tipo desativado visível e não mostra "Salvar e novo"', async () => {
    render(<FormAtendimento inicial={existente} onSalvo={vi.fn()} onCancelar={vi.fn()} />);
    expect(((await screen.findByLabelText(/Nome do responsável familiar/)) as HTMLInputElement).value).toBe('João');
    expect((screen.getByLabelText(/^Endereço/) as HTMLInputElement).value).toBe('Rua A');
    expect((screen.getByRole('checkbox', { name: 'TIPO DESATIVADO' }) as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByRole('button', { name: 'Salvar e novo' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeTruthy();
    expect(screen.queryByRole('timer')).toBeNull(); // edição (admin) não tem cronômetro
  });

  it('salvar em edição envia id existente e os tipos anteriores (para sincronizar)', async () => {
    const user = userEvent.setup();
    const onSalvo = vi.fn();
    render(<FormAtendimento inicial={existente} onSalvo={onSalvo} />);
    await user.click(await screen.findByRole('checkbox', { name: 'TIPO DESATIVADO' }));
    await user.click(screen.getByRole('checkbox', { name: 'VISITAS - VISITAS REALIZADAS' }));
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(onSalvo).toHaveBeenCalledWith('id-novo', false));
    const [, tipos, id, anteriores] = mocks.salvarAtendimento.mock.calls[0];
    expect(tipos).toEqual([1, 2]);
    expect(id).toBe('a1');
    expect(anteriores).toEqual([1, 77]);
  });
});

describe('FormAtendimento — edição do admin em registro antigo (v3)', () => {
  const antigo: AtendimentoDetalhado = {
    id: 'a9',
    data: hojeISO(),
    funcionario_id: 'f1',
    cras_id: 'c1',
    nis: '12345678901', // 11 dígitos com DV errado (gravado antes da validação do DV)
    codigo_familiar: null,
    nome_rf: 'Maria 2 (mãe)', // nome antigo com número
    endereco: 'Rua A',
    referencia: null,
    contato: 'fala com Maria 88 9999-1234 ou 88 3333-4444', // texto livre antigo
    observacoes: null,
    acoes_realizadas: 'Orientação',
    inicio_em: null,
    fim_em: null,
    duracao_segundos: null,
    created_at: '2026-01-10T12:00:00Z',
    updated_at: '2026-01-10T12:00:00Z',
    atendimento_tipos: [{ tipo_id: 1, tipos_atendimento: { descricao: 'INCLUSÃO - FAMÍLIA DE BAIXA RENDA', grupo: 'INCLUSÃO' } }],
  };

  it('mostra o contato antigo como dica e NÃO o envia se o admin não mexer (não apaga nem trunca)', async () => {
    const user = userEvent.setup();
    const onSalvo = vi.fn();
    render(<FormAtendimento inicial={antigo} onSalvo={onSalvo} />);
    const contato = await screen.findByLabelText(/^Contato/);
    expect(screen.getByText(/Registrado antes como: “fala com Maria 88 9999-1234 ou 88 3333-4444”/)).toBeTruthy();
    expect(contato.getAttribute('aria-describedby')).toBe('dica-contato-antigo');
    const endereco = screen.getByLabelText(/^Endereço/);
    await user.clear(endereco);
    await user.type(endereco, 'Rua B, 10');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(onSalvo).toHaveBeenCalled());
    const [campos] = mocks.salvarAtendimento.mock.calls[0];
    expect(campos.endereco).toBe('Rua B, 10');
    expect('contato' in campos).toBe(false);
    // Nome antigo com número e NIS antigo sem DV válido não bloqueiam (o banco também só valida se mudar).
    expect(campos.nome_rf).toBe('Maria 2 (mãe)');
  });

  it('se o admin alterar, o formato novo é exigido (nome sem números, contato só dígitos)', async () => {
    const user = userEvent.setup();
    render(<FormAtendimento inicial={antigo} onSalvo={vi.fn()} />);
    const nome = await screen.findByLabelText(/Nome do responsável familiar/);
    await user.clear(nome);
    await user.type(nome, 'Maria 3');
    const contato = screen.getByLabelText(/^Contato/);
    await user.clear(contato);
    await user.type(contato, '889999');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByText('O nome do responsável familiar não pode conter números.')).toBeTruthy();
    expect(screen.getByText('Contato inválido: informe DDD + número (10 ou 11 dígitos).')).toBeTruthy();
    expect(contato.getAttribute('aria-describedby')).toBe('erro-contato dica-contato-antigo');
    expect(mocks.salvarAtendimento).not.toHaveBeenCalled();
    await user.clear(nome);
    await user.type(nome, 'Maria da Silva');
    await user.type(contato, '91234');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(mocks.salvarAtendimento).toHaveBeenCalled());
    expect(mocks.salvarAtendimento.mock.calls[0][0]).toMatchObject({ nome_rf: 'Maria da Silva', contato: '88999991234' });
  });

  it('obrigatórios continuam exigidos na edição (NIS vazio, endereço, ações)', async () => {
    const user = userEvent.setup();
    render(<FormAtendimento inicial={{ ...antigo, nis: null, endereco: null, acoes_realizadas: null }} onSalvo={vi.fn()} />);
    await screen.findByLabelText(/Nome do responsável familiar/);
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByText('Informe o NIS (11 dígitos).')).toBeTruthy();
    expect(screen.getByText('Informe o endereço.')).toBeTruthy();
    expect(screen.getByText('Descreva as ações realizadas.')).toBeTruthy();
    expect(mocks.salvarAtendimento).not.toHaveBeenCalled();
  });
});

describe('FormAtendimento — cronômetro (v2)', () => {
  async function preencherSemCronometro(user: ReturnType<typeof userEvent.setup>) {
    await user.type(screen.getByLabelText(/^NIS/), NIS_VALIDO);
    await user.type(screen.getByLabelText(/Nome do responsável familiar/), 'Maria');
    await user.type(screen.getByLabelText(/^Endereço/), 'Rua A');
    await user.type(screen.getByLabelText(/^Ações realizadas/), 'Orientação');
    await user.click(screen.getByRole('checkbox', { name: 'VISITAS - VISITAS REALIZADAS' }));
  }

  it('não salva sem iniciar o cronômetro e explica o motivo', async () => {
    const user = userEvent.setup();
    await renderNovo();
    await preencherSemCronometro(user);
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(screen.getByRole('alert').textContent).toMatch(/Inicie o cronômetro/);
    expect(document.getElementById('erro-tempo')?.textContent).toMatch(/Inicie o cronômetro/);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Iniciar' }));
    expect(mocks.salvarAtendimento).not.toHaveBeenCalled();
  });

  it('exige pelo menos 1 segundo marcado', async () => {
    const user = userEvent.setup();
    await renderNovo();
    await preencherSemCronometro(user);
    await user.click(screen.getByRole('button', { name: 'Iniciar' }));
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(screen.getByRole('alert').textContent).toMatch(/pelo menos 1 segundo/);
    expect(mocks.salvarAtendimento).not.toHaveBeenCalled();
  });

  it('pausa não conta tempo; Retomar continua; envia a duração ativa', async () => {
    const user = userEvent.setup();
    const onSalvo = await renderNovo();
    await preencherSemCronometro(user);
    await user.click(screen.getByRole('button', { name: 'Iniciar' }));
    avancar(10_000);
    await user.click(screen.getByRole('button', { name: 'Pausar' }));
    expect(screen.getByRole('timer').textContent).toBe('00:00:10');
    avancar(600_000); // 10 min pausado
    await user.click(screen.getByRole('button', { name: 'Retomar' }));
    avancar(5_000);
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(onSalvo).toHaveBeenCalled());
    const [campos] = mocks.salvarAtendimento.mock.calls[0];
    expect(campos.duracao_segundos).toBe(15);
    expect(campos.inicio_em).toBe('2026-12-28T13:00:00.000Z');
  });

  it('o tempo sobrevive a recarregar a página (localStorage por usuário)', async () => {
    const user = userEvent.setup();
    await renderNovo();
    await user.click(screen.getByRole('button', { name: 'Iniciar' }));
    cleanup(); // "recarrega"
    avancar(3_723_000); // 1h 2min 3s
    await renderNovo();
    expect(screen.getByRole('timer').textContent).toBe('01:02:03');
    expect(screen.getByRole('button', { name: 'Pausar' })).toBeTruthy();
    // Outro usuário no mesmo navegador não herda o cronômetro.
    cleanup();
    render(<FormAtendimento inicial={null} onSalvo={vi.fn()} usuarioId="u2" />);
    await screen.findByLabelText(/Nome do responsável familiar/);
    expect(screen.getByRole('timer').textContent).toBe('00:00:00');
  });

  it('visor atualiza a cada segundo enquanto roda', async () => {
    const user = userEvent.setup();
    await renderNovo();
    await user.click(screen.getByRole('button', { name: 'Iniciar' }));
    avancar(2_000);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 1100)); // intervalo real de redesenho
    });
    expect(screen.getByRole('timer').textContent).toBe('00:00:02');
  });

  it('não existe botão Zerar (v3)', async () => {
    const user = userEvent.setup();
    await renderNovo();
    await user.click(screen.getByRole('button', { name: 'Iniciar' }));
    avancar(5_000);
    await user.click(screen.getByRole('button', { name: 'Pausar' }));
    expect(screen.queryByRole('button', { name: /Zerar/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Retomar' })).toBeTruthy();
  });

  it('erro do servidor NÃO zera o cronômetro', async () => {
    const user = userEvent.setup();
    mocks.salvarAtendimento.mockRejectedValue({ code: 'P0001', message: 'Falhou.' });
    await renderNovo();
    await preencherSemCronometro(user);
    await user.click(screen.getByRole('button', { name: 'Iniciar' }));
    avancar(7_000);
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Falhou/);
    expect(screen.getByRole('timer').textContent).toBe('00:00:07');
  });

  it('troca de usuário sem recarregar: cada um vê o próprio cronômetro e nada vaza entre as chaves', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<FormAtendimento inicial={null} onSalvo={vi.fn()} usuarioId="u1" />);
    await screen.findByLabelText(/Nome do responsável familiar/);
    await user.click(screen.getByRole('button', { name: 'Iniciar' }));
    avancar(4_000);
    await user.click(screen.getByRole('button', { name: 'Pausar' }));
    rerender(<FormAtendimento inicial={null} onSalvo={vi.fn()} usuarioId="u2" />);
    await waitFor(() => expect(screen.getByRole('timer').textContent).toBe('00:00:00'));
    expect(screen.getByRole('button', { name: 'Iniciar' })).toBeTruthy();
    expect(localStorage.getItem('apontamento:cronometro:v1:u2')).toBeNull();
    // u2 inicia o seu; u1 continua com os 4 s pausados.
    await user.click(screen.getByRole('button', { name: 'Iniciar' }));
    avancar(2_000);
    rerender(<FormAtendimento inicial={null} onSalvo={vi.fn()} usuarioId="u1" />);
    await waitFor(() => expect(screen.getByRole('timer').textContent).toBe('00:00:04'));
    expect(screen.getByRole('button', { name: 'Retomar' })).toBeTruthy();
    expect(JSON.parse(localStorage.getItem('apontamento:cronometro:v1:u2') ?? '{}').rodandoDesde).toBeTypeOf('number');
  });

  it('"Salvar e novo" envia o tempo, zera o cronômetro e exige ▶ Iniciar no próximo', async () => {
    const user = userEvent.setup();
    const onSalvo = await renderNovo();
    await preencherSemCronometro(user);
    await user.click(screen.getByRole('button', { name: 'Iniciar' }));
    avancar(30_000);
    await user.click(screen.getByRole('button', { name: 'Salvar e novo' }));
    await waitFor(() => expect(onSalvo).toHaveBeenCalledWith('id-novo', true));
    expect(mocks.salvarAtendimento.mock.calls[0][0].duracao_segundos).toBe(30);
    expect(screen.getByRole('timer').textContent).toBe('00:00:00');
    expect(localStorage.getItem('apontamento:cronometro:v1:u1')).toBeNull();
    // Próximo atendimento sem iniciar: bloqueado.
    await preencherSemCronometro(user);
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(screen.getByRole('alert').textContent).toMatch(/Inicie o cronômetro/);
    expect(mocks.salvarAtendimento).toHaveBeenCalledTimes(1);
  });

  it('outra aba que salvou (zerou) zera também esta aba', async () => {
    const user = userEvent.setup();
    await renderNovo();
    await user.click(screen.getByRole('button', { name: 'Iniciar' }));
    avancar(3_000);
    localStorage.removeItem('apontamento:cronometro:v1:u1');
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'apontamento:cronometro:v1:u1', newValue: null }));
    });
    expect(screen.getByRole('timer').textContent).toBe('00:00:00');
    expect(screen.getByRole('button', { name: 'Iniciar' })).toBeTruthy();
  });
});
