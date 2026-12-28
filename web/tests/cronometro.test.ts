import { describe, expect, it } from 'vitest';
import {
  CRONOMETRO_ZERADO,
  chaveCronometro,
  dadosTempo,
  decorridoSegundos,
  desserializar,
  iniciar,
  pausar,
  serializar,
  situacao,
  validarCronometro,
  zerar,
} from '../src/lib/cronometro';

const T0 = Date.parse('2026-12-28T13:00:00Z');
const s = (n: number) => n * 1000;

describe('cronômetro (lib pura)', () => {
  it('começa parado e guarda inicio_em no primeiro start', () => {
    expect(situacao(CRONOMETRO_ZERADO)).toBe('parado');
    const e = iniciar(CRONOMETRO_ZERADO, T0);
    expect(situacao(e)).toBe('rodando');
    expect(e.inicioEm).toBe('2026-12-28T13:00:00.000Z');
    expect(decorridoSegundos(e, T0 + s(42))).toBe(42);
  });

  it('pausa desconta o tempo parado e retomar não muda inicio_em', () => {
    let e = iniciar(CRONOMETRO_ZERADO, T0);
    e = pausar(e, T0 + s(30));
    expect(situacao(e)).toBe('pausado');
    expect(decorridoSegundos(e, T0 + s(5000))).toBe(30);
    e = iniciar(e, T0 + s(100));
    expect(e.inicioEm).toBe('2026-12-28T13:00:00.000Z');
    expect(decorridoSegundos(e, T0 + s(110))).toBe(40);
    e = pausar(e, T0 + s(110));
    expect(e.acumuladoMs).toBe(s(40));
  });

  it('iniciar rodando e pausar pausado são idempotentes', () => {
    const r = iniciar(CRONOMETRO_ZERADO, T0);
    expect(iniciar(r, T0 + s(10))).toBe(r);
    const p = pausar(r, T0 + s(10));
    expect(pausar(p, T0 + s(20))).toBe(p);
  });

  it('relógio voltando para trás não gera tempo negativo', () => {
    const e = iniciar(CRONOMETRO_ZERADO, T0);
    expect(decorridoSegundos(e, T0 - s(60))).toBe(0);
  });

  it('zerar volta ao estado inicial', () => {
    expect(zerar()).toEqual(CRONOMETRO_ZERADO);
  });

  it('validação para salvar', () => {
    expect(validarCronometro(CRONOMETRO_ZERADO, T0)).toMatch(/Inicie o cronômetro/);
    const e = iniciar(CRONOMETRO_ZERADO, T0);
    expect(validarCronometro(e, T0 + 500)).toMatch(/pelo menos 1 segundo/);
    expect(validarCronometro(e, T0 + s(1))).toBeNull();
    expect(validarCronometro(e, T0 + s(43200))).toBeNull();
    expect(validarCronometro(e, T0 + s(43201))).toMatch(/12 horas/);
    const p = pausar(e, T0 + s(60));
    expect(validarCronometro(p, T0 + s(43300))).toMatch(/12 horas/);
    expect(validarCronometro(e, T0 - s(3600))).toMatch(/inválido/);
  });

  it('dadosTempo envia inicio_em ISO e duração inteira', () => {
    let e = iniciar(CRONOMETRO_ZERADO, T0);
    e = pausar(e, T0 + 90_700);
    expect(dadosTempo(e, T0 + s(999))).toEqual({ inicio_em: '2026-12-28T13:00:00.000Z', duracao_segundos: 90 });
  });

  it('serialização round-trip e leitura defensiva do localStorage', () => {
    const e = pausar(iniciar(CRONOMETRO_ZERADO, T0), T0 + s(5));
    expect(desserializar(serializar(e))).toEqual(e);
    const r = iniciar(CRONOMETRO_ZERADO, T0);
    expect(desserializar(serializar(r))).toEqual(r);
    expect(desserializar(null)).toEqual(CRONOMETRO_ZERADO);
    expect(desserializar('{lixo')).toEqual(CRONOMETRO_ZERADO);
    expect(desserializar('{"inicioEm":"não é data","acumuladoMs":5}')).toEqual(CRONOMETRO_ZERADO);
    expect(desserializar('{"inicioEm":"2026-12-28T13:00:00.000Z","acumuladoMs":-9,"rodandoDesde":"x","motivoPausa":"hack"}')).toEqual({
      inicioEm: '2026-12-28T13:00:00.000Z',
      acumuladoMs: 0,
      rodandoDesde: null,
      motivoPausa: null,
    });
    const auto = pausar(iniciar(CRONOMETRO_ZERADO, T0), T0 + s(5), 'almoco');
    expect(desserializar(serializar(auto))).toEqual(auto);
  });

  it('chave por usuário', () => {
    expect(chaveCronometro('abc')).toBe('apontamento:cronometro:v1:abc');
    expect(chaveCronometro('a')).not.toBe(chaveCronometro('b'));
  });
});
