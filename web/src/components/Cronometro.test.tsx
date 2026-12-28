// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import Cronometro from './Cronometro';
import { useCronometro } from '../hooks/useCronometro';
import { serializar, iniciar, pausar, CRONOMETRO_ZERADO } from '../lib/cronometro';

const CHAVE = 'apontamento:cronometro:v1:u1';
const F = (dia: string, hhmm: string, ss = '00') => new Date(`${dia}T${hhmm}:${ss}-03:00`);
const HOJE = '2026-12-28';

function Teste() {
  const c = useCronometro('u1');
  return <Cronometro cronometro={c} />;
}

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const visor = () => screen.getByRole('timer').textContent;

describe('Cronômetro v3 — pausas automáticas (relógio de Fortaleza)', () => {
  it('cruza 11:30 rodando: pausa sozinho, conta até 11:30 e mostra o aviso; ▶ retoma', () => {
    vi.setSystemTime(F(HOJE, '11:29', '50'));
    render(<Teste />);
    expect(screen.queryByRole('button', { name: /Zerar/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Iniciar' }));
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(visor()).toBe('00:00:10');
    expect(screen.getByText('Cronômetro pausado automaticamente às 11:30 (almoço). Toque em ▶ para retomar.')).toBeTruthy();
    expect(JSON.parse(localStorage.getItem(CHAVE) ?? '{}')).toMatchObject({ rodandoDesde: null, motivoPausa: 'almoco' });
    fireEvent.click(screen.getByRole('button', { name: 'Retomar' }));
    expect(screen.queryByText(/pausado automaticamente/)).toBeNull();
    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    expect(visor()).toBe('00:00:15');
  });

  it('cruza 17:00 rodando: pausa com aviso de fim do expediente', () => {
    vi.setSystemTime(F(HOJE, '16:59'));
    render(<Teste />);
    fireEvent.click(screen.getByRole('button', { name: 'Iniciar' }));
    act(() => {
      vi.advanceTimersByTime(120_000);
    });
    expect(visor()).toBe('00:01:00');
    expect(screen.getByRole('button', { name: 'Retomar' })).toBeTruthy();
    expect(screen.getByText(/pausado automaticamente às 17:00 \(fim do expediente\)/)).toBeTruthy();
  });

  it('aba fechada das 11:00 às 13:00: ao reabrir mostra só 30 min e pausado', () => {
    localStorage.setItem(CHAVE, serializar(iniciar(CRONOMETRO_ZERADO, F(HOJE, '11:00').getTime())));
    vi.setSystemTime(F(HOJE, '13:00'));
    render(<Teste />);
    expect(visor()).toBe('00:30:00');
    expect(screen.getByRole('button', { name: 'Retomar' })).toBeTruthy();
    expect(screen.getByText(/pausado automaticamente às 11:30 \(almoço\)/)).toBeTruthy();
    expect(JSON.parse(localStorage.getItem(CHAVE) ?? '{}').motivoPausa).toBe('almoco');
  });

  it('aba suspensa: ao voltar (visibilitychange) recalcula pelos timestamps', () => {
    vi.setSystemTime(F(HOJE, '16:00'));
    render(<Teste />);
    fireEvent.click(screen.getByRole('button', { name: 'Iniciar' }));
    // Timers congelados (aba suspensa): só o relógio anda.
    vi.setSystemTime(F(HOJE, '18:00'));
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(visor()).toBe('01:00:00');
    expect(screen.getByText(/pausado automaticamente às 17:00/)).toBeTruthy();
  });

  it('cronômetro de um dia anterior é descartado ao carregar, com aviso', () => {
    localStorage.setItem(
      CHAVE,
      serializar(pausar(iniciar(CRONOMETRO_ZERADO, F('2026-12-27', '17:10').getTime()), F('2026-12-27', '17:20').getTime())),
    );
    vi.setSystemTime(F(HOJE, '08:00'));
    render(<Teste />);
    expect(visor()).toBe('00:00:00');
    expect(screen.getByRole('button', { name: 'Iniciar' })).toBeTruthy();
    expect(screen.getByText(/iniciado em 27\/12\/2026 era de outro dia e foi descartado/)).toBeTruthy();
    expect(localStorage.getItem(CHAVE)).toBeNull();
  });

  it('iniciado às 17:10 continua rodando à noite (só pausaria às 11:30 do dia seguinte)', () => {
    vi.setSystemTime(F(HOJE, '17:10'));
    render(<Teste />);
    fireEvent.click(screen.getByRole('button', { name: 'Iniciar' }));
    act(() => {
      vi.advanceTimersByTime(2 * 3600_000);
    });
    expect(visor()).toBe('02:00:00');
    expect(screen.getByRole('button', { name: 'Pausar' })).toBeTruthy();
  });
});

describe('Cronômetro — Descartar este tempo (P15)', () => {
  const descartar = () => screen.queryByRole('button', { name: 'Descartar este tempo' });

  it('só aparece pausado com tempo > 0 (não parado, não rodando)', () => {
    vi.setSystemTime(F(HOJE, '09:00'));
    render(<Teste />);
    expect(descartar()).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Iniciar' }));
    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    expect(descartar()).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Pausar' }));
    expect(descartar()).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retomar' }));
    expect(descartar()).toBeNull();
  });

  it('confirmar zera o visor e o localStorage; foco volta ao ▶ Iniciar', () => {
    vi.setSystemTime(F(HOJE, '09:00'));
    render(<Teste />);
    fireEvent.click(screen.getByRole('button', { name: 'Iniciar' }));
    act(() => {
      vi.advanceTimersByTime(65_000);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Pausar' }));
    fireEvent.click(descartar()!);
    const grupo = screen.getByRole('group', { name: 'Descartar o tempo registrado (00:01:05)? Essa ação não pode ser desfeita.' });
    expect(grupo).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancelar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Descartar tempo' }));
    expect(visor()).toBe('00:00:00');
    expect(localStorage.getItem(CHAVE)).toBeNull();
    expect(screen.getByRole('button', { name: 'Iniciar' })).toBe(document.activeElement);
    expect(descartar()).toBeNull();
  });

  it('Cancelar (ou Esc) mantém o tempo e devolve o foco ao link', () => {
    vi.setSystemTime(F(HOJE, '09:00'));
    render(<Teste />);
    fireEvent.click(screen.getByRole('button', { name: 'Iniciar' }));
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Pausar' }));
    fireEvent.click(descartar()!);
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(visor()).toBe('00:00:10');
    expect(document.activeElement).toBe(descartar());
    fireEvent.click(descartar()!);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Cancelar' }), { key: 'Escape' });
    expect(screen.queryByRole('group', { name: /Descartar o tempo/ })).toBeNull();
    expect(visor()).toBe('00:00:10');
    expect(localStorage.getItem(CHAVE)).not.toBeNull();
  });

  it('também aparece na pausa automática das 11:30', () => {
    localStorage.setItem(CHAVE, serializar(iniciar(CRONOMETRO_ZERADO, F(HOJE, '11:00').getTime())));
    vi.setSystemTime(F(HOJE, '13:00'));
    render(<Teste />);
    expect(screen.getByText(/pausado automaticamente às 11:30/)).toBeTruthy();
    fireEvent.click(descartar()!);
    fireEvent.click(screen.getByRole('button', { name: 'Descartar tempo' }));
    expect(visor()).toBe('00:00:00');
    expect(screen.queryByText(/pausado automaticamente/)).toBeNull();
    expect(localStorage.getItem(CHAVE)).toBeNull();
  });
});
