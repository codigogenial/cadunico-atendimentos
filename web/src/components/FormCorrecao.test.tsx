// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AtendimentoDetalhado, TipoAtendimento } from '../lib/types';

const m = vi.hoisted(() => ({ listarTipos: vi.fn(), solicitar: vi.fn(), avisar: vi.fn() }));
vi.mock('../lib/dados', () => ({
  listarTipos: m.listarTipos,
  solicitarCorrecao: m.solicitar,
  avisarCorrecoesAlteradas: m.avisar,
}));
vi.mock('../lib/supabase', () => ({ mensagemErro: (e: { message?: string }) => e?.message ?? 'erro' }));

import FormCorrecao from './FormCorrecao';

const TIPOS: TipoAtendimento[] = [{ id: 1, grupo: 'INCLUSÃO', descricao: 'INCLUSÃO - FAMÍLIA DE BAIXA RENDA', ordem: 10, ativo: true }];
const antigo: AtendimentoDetalhado = {
  id: 'a1',
  data: '2026-12-20',
  funcionario_id: 'f1',
  cras_id: 'c1',
  nis: null,
  codigo_familiar: null,
  nome_rf: 'José 2',
  endereco: null,
  referencia: null,
  contato: 'ligar à tarde',
  observacoes: null,
  acoes_realizadas: null,
  inicio_em: null,
  fim_em: null,
  duracao_segundos: null,
  created_at: '2026-12-20T12:00:00Z',
  updated_at: '2026-12-20T12:00:00Z',
  atendimento_tipos: [{ tipo_id: 1, tipos_atendimento: { descricao: 'INCLUSÃO - FAMÍLIA DE BAIXA RENDA', grupo: 'INCLUSÃO' } }],
};

beforeEach(() => {
  m.listarTipos.mockReset().mockResolvedValue(TIPOS);
  m.solicitar.mockReset().mockResolvedValue('s1');
  m.avisar.mockReset();
});
afterEach(cleanup);

describe('FormCorrecao — registro antigo (v3)', () => {
  it('mostra o contato antigo em texto livre e não o envia quando só outro campo muda', async () => {
    const user = userEvent.setup();
    const onEnviado = vi.fn();
    render(<FormCorrecao atendimento={antigo} onEnviado={onEnviado} onCancelar={vi.fn()} />);
    await screen.findByLabelText(/^Endereço/);
    expect(screen.getByText(/Registrado antes como: “ligar à tarde”/)).toBeTruthy();
    expect((screen.getByLabelText(/^Contato/) as HTMLInputElement).value).toBe('');
    await user.type(screen.getByLabelText(/^Endereço/), 'Rua Nova, 5');
    await user.type(screen.getByLabelText(/Motivo da solicitação/), 'Faltou o endereço');
    await user.click(screen.getByRole('button', { name: 'Enviar solicitação' }));
    await waitFor(() => expect(onEnviado).toHaveBeenCalled());
    // Nome antigo com número, NIS/ações vazios e contato livre não bloqueiam; só o endereço vai.
    expect(m.solicitar.mock.calls[0][0]).toMatchObject({ tipo: 'alteracao', dados: { endereco: 'Rua Nova, 5' }, tipos: null });
  });

  it('contato alterado: só dígitos, 10 ou 11 (mesma mensagem do banco)', async () => {
    const user = userEvent.setup();
    render(<FormCorrecao atendimento={antigo} onEnviado={vi.fn()} onCancelar={vi.fn()} />);
    const contato = await screen.findByLabelText(/^Contato/);
    await user.type(contato, 'abc(88)9999');
    expect((contato as HTMLInputElement).value).toBe('(88) 9999');
    await user.type(screen.getByLabelText(/Motivo da solicitação/), 'Telefone novo');
    await user.click(screen.getByRole('button', { name: 'Enviar solicitação' }));
    expect(await screen.findByText('Contato inválido: informe DDD + número (10 ou 11 dígitos).')).toBeTruthy();
    expect(m.solicitar).not.toHaveBeenCalled();
    await user.type(contato, '91234');
    await user.click(screen.getByRole('button', { name: 'Enviar solicitação' }));
    await waitFor(() => expect(m.solicitar).toHaveBeenCalled());
    expect(m.solicitar.mock.calls[0][0].dados).toEqual({ contato: '88999991234' });
  });
});
