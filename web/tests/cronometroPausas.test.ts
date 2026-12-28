import { afterEach, describe, expect, it } from 'vitest';
import {
  CRONOMETRO_ZERADO,
  aplicarPausaAutomatica,
  avisoPausa,
  dataFortaleza,
  decorridoSegundos,
  deOutroDia,
  iniciar,
  irrecuperavel,
  normalizar,
  pausar,
  proximoLimite,
  situacao,
} from '../src/lib/cronometro';
import { validarAlteracoes } from '../src/components/CamposAtendimento';

/** Horário de Fortaleza (UTC−3) → epoch ms. */
const F = (dia: string, hhmm: string) => Date.parse(`${dia}T${hhmm}:00-03:00`);
const HOJE = '2026-12-28';
const AMANHA = '2026-12-29';

describe('cronômetro v3 — horários-limite de Fortaleza', () => {
  it('próximo limite: 11:30 (almoço), depois 17:00 (expediente), depois 11:30 do dia seguinte', () => {
    expect(proximoLimite(F(HOJE, '08:00'))).toEqual({ em: F(HOJE, '11:30'), motivo: 'almoco' });
    expect(proximoLimite(F(HOJE, '11:30'))).toEqual({ em: F(HOJE, '17:00'), motivo: 'expediente' });
    expect(proximoLimite(F(HOJE, '13:00'))).toEqual({ em: F(HOJE, '17:00'), motivo: 'expediente' });
    expect(proximoLimite(F(HOJE, '17:10'))).toEqual({ em: F(AMANHA, '11:30'), motivo: 'almoco' });
    expect(proximoLimite(F(HOJE, '23:59'))).toEqual({ em: F(AMANHA, '11:30'), motivo: 'almoco' });
  });

  it('data de Fortaleza não depende do UTC (21h em Fortaleza já é o dia seguinte em UTC)', () => {
    expect(dataFortaleza(F(HOJE, '21:00'))).toBe(HOJE);
    expect(dataFortaleza(F(HOJE, '00:00'))).toBe(HOJE);
    expect(dataFortaleza(F(HOJE, '00:00') - 1)).toBe('2026-12-27');
  });

  it('cruzar 11:30 rodando: conta só até 11:30 e pausa com motivo almoço', () => {
    const e = iniciar(CRONOMETRO_ZERADO, F(HOJE, '11:00'));
    expect(aplicarPausaAutomatica(e, F(HOJE, '11:29'))).toBe(e);
    const p = aplicarPausaAutomatica(e, F(HOJE, '11:45'));
    expect(situacao(p)).toBe('pausado');
    expect(p.motivoPausa).toBe('almoco');
    expect(decorridoSegundos(p, F(HOJE, '11:45'))).toBe(30 * 60);
    expect(avisoPausa(p.motivoPausa)).toBe('Cronômetro pausado automaticamente às 11:30 (almoço). Toque em ▶ para retomar.');
  });

  it('aba fechada das 11:00 às 13:00: ao reabrir conta só até 11:30', () => {
    const e = iniciar(CRONOMETRO_ZERADO, F(HOJE, '11:00'));
    const r = normalizar(e, F(HOJE, '13:00'));
    expect(r.descartado).toBe(false);
    expect(r.estado.motivoPausa).toBe('almoco');
    expect(decorridoSegundos(r.estado, F(HOJE, '13:00'))).toBe(30 * 60);
  });

  it('retomar às 13:00 limpa o aviso e pausa de novo às 17:00 (fim do expediente)', () => {
    let e = normalizar(iniciar(CRONOMETRO_ZERADO, F(HOJE, '11:00')), F(HOJE, '13:00')).estado;
    e = iniciar(e, F(HOJE, '13:00'));
    expect(e.motivoPausa).toBeNull();
    expect(e.inicioEm).toBe(new Date(F(HOJE, '11:00')).toISOString());
    expect(aplicarPausaAutomatica(e, F(HOJE, '16:59'))).toBe(e);
    const p = aplicarPausaAutomatica(e, F(HOJE, '17:20'));
    expect(p.motivoPausa).toBe('expediente');
    expect(decorridoSegundos(p, F(HOJE, '18:00'))).toBe((30 + 4 * 60) * 60);
    expect(avisoPausa('expediente')).toMatch(/às 17:00 \(fim do expediente\)/);
  });

  it('pausa manual não tem motivo; retomar depois do limite (hora extra) é permitido', () => {
    const m = pausar(iniciar(CRONOMETRO_ZERADO, F(HOJE, '09:00')), F(HOJE, '09:10'));
    expect(m.motivoPausa).toBeNull();
    expect(avisoPausa(m.motivoPausa)).toBeNull();
    const extra = iniciar(CRONOMETRO_ZERADO, F(HOJE, '17:05'));
    expect(aplicarPausaAutomatica(extra, F(HOJE, '18:30'))).toBe(extra);
  });

  it('iniciado às 17:10: não pausa até 11:30 do dia seguinte, mas é descartado no dia seguinte', () => {
    const e = iniciar(CRONOMETRO_ZERADO, F(HOJE, '17:10'));
    expect(normalizar(e, F(HOJE, '23:59')).estado).toBe(e);
    const r = normalizar(e, F(AMANHA, '08:00'));
    expect(r.descartado).toBe(true);
    expect(r.diaDescartado).toBe(HOJE);
    expect(r.estado).toEqual(CRONOMETRO_ZERADO);
    expect(deOutroDia(e, F(AMANHA, '08:00'))).toBe(true);
  });

  it('pausado de ontem é descartado; sem cronômetro não há descarte', () => {
    const p = pausar(iniciar(CRONOMETRO_ZERADO, F('2026-12-27', '10:00')), F('2026-12-27', '10:05'));
    expect(normalizar(p, F(HOJE, '07:00')).descartado).toBe(true);
    expect(normalizar(CRONOMETRO_ZERADO, F(HOJE, '07:00')).descartado).toBe(false);
  });

  describe('aparelho em outro fuso', () => {
    // Node aplica mudanças em process.env.TZ em tempo de execução.
    const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
    const tzOriginal = env.TZ;
    afterEach(() => {
      env.TZ = tzOriginal;
    });
    it('os limites continuam no horário de Fortaleza (Tóquio e Lisboa)', () => {
      for (const tz of ['Asia/Tokyo', 'Europe/Lisbon', 'America/Manaus']) {
        env.TZ = tz;
        expect(new Date(F(HOJE, '10:00')).getHours()).not.toBe(10); // o fuso do "aparelho" mudou mesmo
        expect(proximoLimite(F(HOJE, '10:00')).em).toBe(Date.parse('2026-12-28T14:30:00Z'));
        expect(dataFortaleza(F(HOJE, '22:00'))).toBe(HOJE);
        const p = aplicarPausaAutomatica(iniciar(CRONOMETRO_ZERADO, F(HOJE, '16:00')), F(HOJE, '18:00'));
        expect(decorridoSegundos(p, F(HOJE, '18:00'))).toBe(60 * 60);
      }
    });
  });

  it('irrecuperável: mais de 12 h desde o início ou início no futuro', () => {
    const e = pausar(iniciar(CRONOMETRO_ZERADO, F(HOJE, '05:00')), F(HOJE, '05:10'));
    expect(irrecuperavel(e, F(HOJE, '16:00'))).toBe(false);
    expect(irrecuperavel(e, F(HOJE, '17:30'))).toBe(true);
    expect(irrecuperavel(iniciar(CRONOMETRO_ZERADO, F(HOJE, '12:00')), F(HOJE, '11:00'))).toBe(true);
    expect(irrecuperavel(CRONOMETRO_ZERADO, F(HOJE, '11:00'))).toBe(false);
  });
});

describe('validarAlteracoes (pedido de correção valida só o que mudou — P10)', () => {
  const original = {
    data: '2026-12-20',
    nis: '12345678901', // inválido, gravado antes da validação
    codigo_familiar: '',
    nome_rf: 'Maria',
    endereco: '',
    referencia: '',
    contato: '',
    observacoes: '',
    acoes_realizadas: '',
  };
  it('campos antigos inválidos/vazios não bloqueiam a alteração de outro campo', () => {
    expect(validarAlteracoes(original, { ...original, contato: '88999991234' }, [1], [1], '2026-12-28')).toEqual({});
  });
  it('o campo alterado é validado (NIS inválido, esvaziar obrigatório)', () => {
    const base = { ...original, nis: '12345678900', endereco: 'Rua A', acoes_realizadas: 'Orientação' };
    const e = validarAlteracoes(base, { ...base, nis: '', endereco: ' ', acoes_realizadas: '' }, [1], [1], '2026-12-28');
    expect(e).toEqual({ nis: 'Informe o NIS (11 dígitos).', endereco: 'Informe o endereço.', acoes_realizadas: 'Descreva as ações realizadas.' });
    expect(validarAlteracoes(original, { ...original, nis: '123' }, [1], [1], '2026-12-28').nis).toMatch(/NIS inválido/);
  });
  it('tipos só são validados se mudaram', () => {
    expect(validarAlteracoes(original, original, [], [], '2026-12-28')).toEqual({});
    expect(validarAlteracoes(original, original, [1], [], '2026-12-28').tipos).toBeDefined();
    expect(validarAlteracoes(original, original, [2, 1], [1, 2], '2026-12-28')).toEqual({});
  });
});
