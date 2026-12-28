// @vitest-environment jsdom
(globalThis as unknown as { process: { env: Record<string, string> } }).process.env.TZ = 'America/Fortaleza';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const m = vi.hoisted(() => ({ chamadas: [] as unknown[], erro: null as null | { code: string; message: string } }));

vi.mock('../../lib/dadosGestao', () => ({
  salvarAusencia: async (...args: unknown[]) => {
    m.chamadas.push(args);
    if (m.erro) throw m.erro;
    return 'nova';
  },
  mensagemErroGestao: (e: { message?: string }) => e?.message ?? 'erro',
}));

import FormAusencia, { validarAusencia } from './FormAusencia';
import { podeRegistrarAusencia } from './TabelaAusencias';
import type { Perfil } from '../../lib/types';

const p = (id: string, papel: Perfil['papel'], cras: string | null): Perfil =>
  ({ id, nome: id.toUpperCase(), papel, cras_id: cras, ativo: true, created_at: '' }) as Perfil;
const admin = p('adm', 'admin', null);
const coord = p('coord', 'coordenador', 'c1');
const ana = p('ana', 'funcionario', 'c1');

beforeEach(() => {
  m.chamadas = [];
  m.erro = null;
});
afterEach(cleanup);

describe('Ausências (G-E1)', () => {
  it('quem registra: admin qualquer um; coordenador só o seu CRAS e nunca a si mesmo (Q3)', () => {
    expect(podeRegistrarAusencia(admin, coord)).toBe(true);
    expect(podeRegistrarAusencia(coord, ana)).toBe(true);
    expect(podeRegistrarAusencia(coord, coord)).toBe(false);
    expect(podeRegistrarAusencia(coord, p('zeca', 'funcionario', 'c2'))).toBe(false);
    expect(podeRegistrarAusencia(ana, ana)).toBe(false);
  });

  it('validação: datas, meio período de um dia, sem CID e motivo em mês encerrado', () => {
    const base = { funcionario_id: 'ana', inicio: '2026-12-07', fim: '2026-12-11', categoria: 'ferias' as const, meio_periodo: false, observacao: '', motivo: '' };
    expect(validarAusencia(base, false)).toBeNull();
    expect(validarAusencia({ ...base, fim: '2026-12-01' }, false)).toMatch(/anterior/);
    expect(validarAusencia({ ...base, meio_periodo: true }, false)).toBe('Meio período só vale para um único dia.');
    expect(validarAusencia({ ...base, categoria: 'saude', observacao: 'gripe' }, false)).toMatch(/CID/);
    expect(validarAusencia({ ...base, observacao: 'CID J11' }, false)).toMatch(/CID/);
    expect(validarAusencia(base, true)).toMatch(/motivo/);
  });

  it('registra pelo RPC e mostra o aviso LGPD; atestado não tem observação', async () => {
    const user = userEvent.setup();
    const onSalvo = vi.fn();
    render(<FormAusencia perfil={coord} elegiveis={[ana]} inicial={null} hoje="2026-12-28" onSalvo={onSalvo} onCancelar={() => {}} />);
    expect(document.querySelector('.aviso-lgpd')).toBeTruthy();
    await user.selectOptions(screen.getByLabelText(/Servidor/), 'ana');
    await user.selectOptions(screen.getByLabelText(/Categoria/), 'saude');
    expect(screen.queryByLabelText(/Observação/)).toBeNull();
    await user.type(screen.getByLabelText(/Início/), '07122026');
    await user.clear(screen.getByLabelText(/Fim/));
    await user.type(screen.getByLabelText(/Fim/), '11122026');
    await user.click(screen.getByRole('button', { name: 'Salvar ausência' }));
    expect(onSalvo).toHaveBeenCalledWith('Ausência registrada. A meta ajustada foi recalculada.');
    const [id, dados] = m.chamadas[0] as [unknown, Record<string, unknown>];
    expect(id).toBeNull();
    expect(dados).toMatchObject({ funcionario_id: 'ana', inicio: '2026-12-07', fim: '2026-12-11', categoria: 'saude' });
  });
});
