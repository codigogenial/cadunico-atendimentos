// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';

const m = vi.hoisted(() => ({ pendente: null as unknown, chamadas: 0, lidas: [] as number[], falhar: false }));

vi.mock('../lib/novidades', () => ({
  novidadesPendentes: async () => {
    m.chamadas++;
    if (m.falhar) throw new Error('sem v5');
    return m.pendente;
  },
  marcarVersaoLida: async (id: number) => {
    m.lidas.push(id);
  },
}));

import AvisoNovidades from './AvisoNovidades';

beforeEach(() => {
  m.pendente = { id: 4, numero: 'v5', titulo: 'Gestão justa', publicada_em: '2026-12-28T10:00:00Z', nao_lidas: 2 };
  m.chamadas = 0;
  m.lidas = [];
  m.falhar = false;
});
afterEach(cleanup);

describe('Aviso de novidades após o login', () => {
  it('consulta uma vez, mostra ver/dispensar e marca como lida ao dispensar', async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><AvisoNovidades usuarioId="u1" /></MemoryRouter>);
    expect(await screen.findByText('Novidades da versão v5')).toBeTruthy();
    expect(screen.getByText(/e mais 1 versão não lida/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Ver novidades' }).getAttribute('href')).toBe('/novidades/v5');
    await user.click(screen.getByRole('button', { name: 'Dispensar' }));
    expect(screen.queryByText('Novidades da versão v5')).toBeNull();
    expect(m.lidas).toEqual([4]);
    expect(m.chamadas).toBe(1);
  });

  it('sem novidades ou com falha não mostra nada', async () => {
    m.falhar = true;
    const { container } = render(<MemoryRouter><AvisoNovidades usuarioId="u1" /></MemoryRouter>);
    await vi.waitFor(() => expect(m.chamadas).toBe(1));
    expect(container.textContent).toBe('');
  });
});
