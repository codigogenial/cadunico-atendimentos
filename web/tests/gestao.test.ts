import { describe, expect, it } from 'vitest';
import {
  chaveMeta,
  classeCalor,
  desempenhoPorFuncionario,
  diasUteis,
  diasUteisDoMes,
  erroPeriodo,
  indicadoresGerais,
  lerAlvo,
  matrizHoraria,
  mesesDoPeriodo,
  metaDiaria,
  metaDoPeriodo,
  metaProporcional,
  ordenarPor,
  percentual,
  periodoDoPreset,
  presetDoPeriodo,
  progressoDasMetas,
  projecaoDoMes,
  serieDiaria,
  statusComRisco,
  statusMeta,
  topTipos,
  type LinhaDiaria,
  type Meta,
} from '../src/lib/gestao';
import { metasParaCopiar, mensagemErroMeta } from '../src/lib/dadosGestao';
import { marcasEixo, indicesRotulos, caminhoBarraH } from '../src/components/graficos/escala';
import type { LinhaRelatorio } from '../src/lib/types';

const meta = (p: Partial<Meta>): Meta => ({
  id: p.id ?? 'm1',
  funcionario_id: 'f1',
  mes: '2026-12-01',
  indicador: 'atendimentos',
  tipo_id: null,
  alvo: 230,
  observacao: null,
  ...p,
});
const dia = (d: string, atend: number, seg = 0, func = 'f1'): LinhaDiaria => ({
  dia: d,
  funcionario_id: func,
  funcionario_nome: func === 'f1' ? 'Ana' : 'Bruno',
  cras_id: 'c1',
  cras_nome: 'CRAS I',
  atendimentos: String(atend),
  segundos: String(seg),
});

describe('dias úteis (seg–sex)', () => {
  it('dezembro/2026 tem 23 dias úteis — o feriado de 25/12 NÃO é descontado (limitação documentada)', () => {
    expect(diasUteisDoMes('2026-12-01')).toBe(23);
    expect(diasUteis('2026-12-25', '2026-12-25')).toBe(1);
  });
  it('novembro/2026 = 21, fevereiro/2026 = 20; fim de semana = 0; período invertido = 0', () => {
    expect(diasUteisDoMes('2026-11-15')).toBe(21);
    expect(diasUteisDoMes('2026-02-01')).toBe(20);
    expect(diasUteis('2026-12-26', '2026-12-27')).toBe(0);
    expect(diasUteis('2026-12-10', '2026-12-01')).toBe(0);
  });
  it('meses do período, inclusive cruzando o ano', () => {
    expect(mesesDoPeriodo('2026-11-23', '2027-01-05')).toEqual(['2026-11-01', '2026-12-01', '2027-01-01']);
    expect(mesesDoPeriodo('2026-12-10', '2026-12-01')).toEqual([]);
  });
});

describe('metas proporcionais', () => {
  it('meta diária = alvo ÷ dias úteis do mês', () => {
    expect(metaDiaria(230, '2026-12-01')).toBe(10);
  });
  it('período parcial dentro do mês', () => {
    // 01–04/12: 4 dias úteis de 23.
    expect(metaProporcional(230, '2026-12-01', '2026-12-01', '2026-12-04')).toBeCloseTo(40);
    expect(metaProporcional(230, '2026-12-01', '2027-01-01', '2027-01-31')).toBe(0);
  });
  it('período cruzando meses soma a parte de cada mês', () => {
    const metas = [meta({ id: 'a', mes: '2026-11-01', alvo: 210 }), meta({ id: 'b', mes: '2026-12-01', alvo: 230 })];
    // Nov: 6 de 21 dias úteis → 60; Dez: 4 de 23 → 40.
    expect(metaDoPeriodo(metas, '2026-11-23', '2026-12-04')).toBeCloseTo(100);
  });
  it('sem meta → null; % e status', () => {
    expect(metaDoPeriodo([], '2026-12-01', '2026-12-31')).toBeNull();
    expect(percentual(10, null)).toBeNull();
    expect(percentual(0, 50)).toBe(0);
    expect(statusMeta(null)).toBe('sem_meta');
    expect(statusMeta(100)).toBe('atingida');
    expect(statusMeta(99.9)).toBe('atencao');
    expect(statusMeta(80)).toBe('atencao');
    expect(statusMeta(79.9)).toBe('abaixo');
    expect(statusMeta(0)).toBe('abaixo');
  });
  it('projeção pelo ritmo e "Em risco" só no mês corrente', () => {
    // 28/12 (seg): 20 dias úteis decorridos; 200 feitos → 10/dia × 23 = 230.
    expect(projecaoDoMes(200, '2026-12-01', '2026-12-28')).toBeCloseTo(230);
    expect(projecaoDoMes(190, '2026-11-01', '2026-12-28')).toBeNull();
    expect(statusComRisco('atingida', 200, 230)).toBe('em_risco');
    expect(statusComRisco('atencao', 229, 230)).toBe('em_risco');
    expect(statusComRisco('atingida', 230, 230)).toBe('atingida');
    expect(statusComRisco('abaixo', 10, 230)).toBe('abaixo');
    expect(statusComRisco('atingida', null, 230)).toBe('atingida');
  });
});

describe('desempenho por funcionário', () => {
  const diario = [dia('2026-12-01', 10, 3600), dia('2026-12-02', 0, 0), dia('2026-12-03', 6, 1800)];
  it('consolida, calcula tempo médio, atend./hora, dias com registro e status', () => {
    const [d] = desempenhoPorFuncionario(diario, [meta({ alvo: 230 })], [], '2026-12-01', '2026-12-04');
    expect(d.atendimentos).toBe(16);
    expect(d.segundos).toBe(5400);
    expect(d.diasComRegistro).toBe(2);
    expect(d.meta).toBeCloseTo(40);
    expect(d.pct).toBeCloseTo(40);
    expect(d.status).toBe('abaixo');
    expect(d.tempoMedio).toBeCloseTo(337.5);
    expect(d.atendPorHora).toBeCloseTo(16 / 1.5);
  });
  it('zero atendimentos: aparece pela lista de pessoas, sem tempo médio e sem divisão por zero', () => {
    const lista = desempenhoPorFuncionario([], [], [{ id: 'f2', nome: 'Bruno' }], '2026-12-01', '2026-12-31');
    expect(lista).toHaveLength(1);
    expect(lista[0]).toMatchObject({ atendimentos: 0, meta: null, pct: null, status: 'sem_meta', tempoMedio: null, atendPorHora: null });
  });
  it('quem tem meta mas nenhum registro também aparece', () => {
    const lista = desempenhoPorFuncionario([], [meta({ funcionario_id: 'f9' })], [], '2026-12-01', '2026-12-31');
    expect(lista[0]).toMatchObject({ funcionario_id: 'f9', atendimentos: 0, status: 'abaixo' });
  });
  it('metas de horas e por tipo NÃO entram na meta de atendimentos nem no % geral', () => {
    const metas = [meta({ id: 'h', indicador: 'horas', alvo: 100 }), meta({ id: 't', tipo_id: 3, alvo: 50 })];
    const lista = desempenhoPorFuncionario(diario, metas, [], '2026-12-01', '2026-12-31');
    expect(lista[0].meta).toBeNull();
    expect(lista[0].metaHoras).toBeCloseTo(100);
    expect(indicadoresGerais(lista).pct).toBeNull();
  });
  it('% geral considera só quem tem meta', () => {
    const lista = desempenhoPorFuncionario(
      [dia('2026-12-01', 23), dia('2026-12-01', 100, 0, 'f2')],
      [meta({ alvo: 230 })],
      [],
      '2026-12-01',
      '2026-12-31',
    );
    const ind = indicadoresGerais(lista);
    expect(ind.atendimentos).toBe(123);
    expect(ind.realizadoComMeta).toBe(23);
    expect(ind.pct).toBeCloseTo(10);
    expect(ind.comMeta).toBe(1);
  });
  it('no mês corrente, ritmo insuficiente vira "Em risco" mesmo com o proporcional ok', () => {
    // Período até 28/12 (20 dias úteis): proporcional 200; 20 feitos = 10% → continua "Abaixo".
    const lista = desempenhoPorFuncionario([dia('2026-12-01', 20)], [meta({ alvo: 230 })], [], '2026-12-01', '2026-12-28', '2026-12-28');
    expect(lista[0].status).toBe('abaixo');
    const ok = desempenhoPorFuncionario([dia('2026-12-01', 200)], [meta({ alvo: 230 })], [], '2026-12-01', '2026-12-28', '2026-12-28');
    // 200 de 200 proporcionais = 100% (atingida) e projeção 200/20×23 = 230 → continua atingida.
    expect(ok[0].status).toBe('atingida');
    const risco = desempenhoPorFuncionario([dia('2026-12-01', 180)], [meta({ alvo: 230 })], [], '2026-12-01', '2026-12-28', '2026-12-28');
    // 180 de 200 = 90% (atenção) e projeção 207 < 230 → em risco.
    expect(risco[0].status).toBe('em_risco');
    expect(risco[0].projecaoPct).toBeCloseTo(90);
    // Período que começa no meio do mês: sem projeção (o diário não traz os dias anteriores).
    const meio = desempenhoPorFuncionario([dia('2026-12-21', 54)], [meta({ alvo: 230 })], [], '2026-12-21', '2026-12-28', '2026-12-28');
    expect(meio[0]).toMatchObject({ status: 'atencao', projecaoPct: null });
  });
});

describe('progresso das metas', () => {
  it('meta geral usa o diário; por tipo usa relatorio_atendimentos; agrupa meses', () => {
    const porTipo = [{ tipo_id: 3, funcionario_id: 'f1', total: '7', tempo_total_segundos: '7200' }] as unknown as LinhaRelatorio[];
    const metas = [
      meta({ id: 'a', mes: '2026-11-01', alvo: 210 }),
      meta({ id: 'b', mes: '2026-12-01', alvo: 230 }),
      meta({ id: 'c', tipo_id: 3, indicador: 'horas', alvo: 23 }),
    ];
    const p = progressoDasMetas(metas, [dia('2026-11-30', 5), dia('2026-12-02', 5)], porTipo, '2026-11-23', '2026-12-04');
    const geral = p.find((x) => x.tipo_id === null)!;
    expect(geral.metas).toHaveLength(2);
    expect(geral.metaPeriodo).toBeCloseTo(100);
    expect(geral.realizado).toBe(10);
    expect(geral.diaria).toBeCloseTo(10);
    const tipo = p.find((x) => x.tipo_id === 3)!;
    expect(tipo.realizado).toBeCloseTo(2);
    expect(tipo.metaPeriodo).toBeCloseTo(4);
    expect(tipo.status).toBe('abaixo');
  });
});

describe('séries e gráficos', () => {
  it('série diária com zeros nos dias sem registro e meta diária só nos dias úteis', () => {
    const s = serieDiaria([dia('2026-12-04', 3)], [meta({ alvo: 230 })], '2026-12-04', '2026-12-07');
    expect(s.map((p) => [p.dia, p.atendimentos, p.meta])).toEqual([
      ['2026-12-04', 3, 10],
      ['2026-12-05', 0, null],
      ['2026-12-06', 0, null],
      ['2026-12-07', 0, 10],
    ]);
  });
  it('série filtrada por funcionário soma só as linhas dele', () => {
    const s = serieDiaria([dia('2026-12-04', 3), dia('2026-12-04', 9, 0, 'f2')], [], '2026-12-04', '2026-12-04', 'f2');
    expect(s[0].atendimentos).toBe(9);
    expect(s[0].meta).toBeNull();
  });
  it('top 10 tipos + Outros', () => {
    const linhas = Array.from({ length: 13 }, (_, i) => ({ tipo_id: i + 1, descricao: `T${i + 1}`, total: String(20 - i) })) as unknown as LinhaRelatorio[];
    const t = topTipos(linhas, 10);
    expect(t).toHaveLength(11);
    expect(t[10]).toMatchObject({ outros: true, rotulo: 'Outros (3 tipos)' });
    expect(t[10].total).toBe(10 + 9 + 8);
  });
  it('matriz dia × hora e classes do mapa de calor', () => {
    const m = matrizHoraria([{ dia_semana: 1, hora: 9, atendimentos: '10' }, { dia_semana: 5, hora: 20, atendimentos: 2 }, { dia_semana: 9, hora: 1, atendimentos: 5 }]);
    expect(m.valores[1][9]).toBe(10);
    expect(m.maximo).toBe(10);
    expect(m.horas[0]).toBe(7);
    expect(m.horas[m.horas.length - 1]).toBe(20);
    expect(classeCalor(0, 10)).toBe(0);
    expect(classeCalor(1, 10)).toBe(1);
    expect(classeCalor(10, 10)).toBe(5);
  });
  it('escala do eixo, rótulos espaçados e barra com base reta', () => {
    expect(marcasEixo(23)).toEqual([0, 10, 20, 30]);
    expect(marcasEixo(0)).toEqual([0, 1]);
    expect(indicesRotulos(31, 6)[0]).toBe(0);
    expect(indicesRotulos(31, 6).at(-1)).toBe(30);
    expect(caminhoBarraH(0, 0, 0, 16)).toBe('');
    expect(caminhoBarraH(10, 0, 50, 16)).toMatch(/^M10,0H56Q60,0 60,4/);
  });
});

describe('filtros, ordenação e utilidades', () => {
  it('presets de período', () => {
    expect(periodoDoPreset('este_mes', '2026-12-28')).toEqual({ inicio: '2026-12-01', fim: '2026-12-28' });
    expect(periodoDoPreset('mes_passado', '2026-12-28')).toEqual({ inicio: '2026-11-01', fim: '2026-11-30' });
    expect(periodoDoPreset('ultimos_30', '2026-12-28')).toEqual({ inicio: '2026-11-29', fim: '2026-12-28' });
    expect(periodoDoPreset('este_ano', '2026-12-28')).toEqual({ inicio: '2026-01-01', fim: '2026-12-28' });
    expect(presetDoPeriodo('2026-11-01', '2026-11-30', '2026-12-28')).toBe('mes_passado');
    expect(presetDoPeriodo('2026-11-02', '2026-11-30', '2026-12-28')).toBe('personalizado');
  });
  it('período máximo de 366 dias', () => {
    expect(erroPeriodo('2024-01-01', '2024-12-31')).toBeNull(); // 366 (bissexto)
    expect(erroPeriodo('2025-01-01', '2026-01-02')).toMatch(/366/);
    expect(erroPeriodo('2026-12-10', '2026-12-01')).toMatch(/inicial/);
  });
  it('ordenação com nulos por último', () => {
    const r = ordenarPor([{ v: 2 }, { v: null }, { v: 5 }], (i) => i.v, 'desc');
    expect(r.map((i) => i.v)).toEqual([5, 2, null]);
    expect(ordenarPor([{ v: 'Ébano' }, { v: 'Ana' }], (i) => i.v, 'asc').map((i) => i.v)).toEqual(['Ana', 'Ébano']);
  });
  it('lê o alvo em formato brasileiro', () => {
    expect(lerAlvo('12')).toBe(12);
    expect(lerAlvo('12,5')).toBe(12.5);
    expect(lerAlvo('1.234,25')).toBe(1234.25);
    expect(lerAlvo('0')).toMatch(/maior que 0/);
    expect(lerAlvo('100001')).toMatch(/100.000/);
    expect(lerAlvo('abc')).toMatch(/inválido/);
    expect(lerAlvo('')).toMatch(/Informe/);
  });
  it('copiar metas: só as que não existem e só de quem o usuário pode definir', () => {
    const anteriores = [meta({ id: 'a', mes: '2026-11-01' }), meta({ id: 'b', mes: '2026-11-01', funcionario_id: 'f2' }), meta({ id: 'c', mes: '2026-11-01', funcionario_id: 'eu' })];
    const atuais = [meta({ id: 'x', mes: '2026-12-01' })];
    const novas = metasParaCopiar(anteriores, atuais, '2026-12-01', (id) => id !== 'eu');
    expect(novas).toEqual([{ funcionario_id: 'f2', mes: '2026-12-01', indicador: 'atendimentos', tipo_id: null, alvo: 230, observacao: null }]);
    expect(chaveMeta(novas[0])).toBe('f2|2026-12-01|atendimentos|0');
  });
  it('mensagens de erro de metas em português', () => {
    expect(mensagemErroMeta({ code: '42501', message: 'Você não pode definir a sua própria meta.' })).toBe('Você não pode definir a sua própria meta.');
    expect(mensagemErroMeta({ code: '42501', message: 'new row violates row-level security policy for table "metas"' })).toMatch(/permissão/);
    expect(mensagemErroMeta({ code: '23505', message: 'duplicate key value violates unique constraint' })).toMatch(/Já existe uma meta/);
    expect(mensagemErroMeta({ code: 'P0001', message: 'O alvo da meta deve ser maior que zero e no máximo 100000.' })).toMatch(/alvo da meta/);
  });
});
