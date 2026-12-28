import { describe, expect, it } from 'vitest';
import { agregar, resumoTempo, somaTotal, tempoPorChave } from '../src/lib/relatorio';
import type { LinhaRelatorio } from '../src/lib/types';

function linha(p: Partial<LinhaRelatorio>): LinhaRelatorio {
  return {
    tipo_id: 1,
    grupo: 'INCLUSÃO',
    descricao: 'INCLUSÃO - A',
    cras_id: 'c1',
    cras_nome: 'CRAS I',
    funcionario_id: 'f1',
    funcionario_nome: 'Ana',
    total: 1,
    ...p,
  };
}

const linhas: LinhaRelatorio[] = [
  linha({ tipo_id: 1, descricao: 'INCLUSÃO - A', funcionario_id: 'f1', funcionario_nome: 'Ana', total: 3 }),
  linha({ tipo_id: 1, descricao: 'INCLUSÃO - A', funcionario_id: 'f2', funcionario_nome: 'Bruno', total: '2' }), // bigint como string
  linha({ tipo_id: 2, grupo: 'VISITAS', descricao: 'VISITAS - B', funcionario_id: 'f2', funcionario_nome: 'Bruno', cras_id: 'c2', cras_nome: 'CRAS II', total: '10' }),
  linha({ tipo_id: 3, grupo: 'OUTROS', descricao: 'ENCAMINHAMENTOS', funcionario_id: 'f1', funcionario_nome: 'Ana', total: 5 }),
];

describe('somaTotal', () => {
  it('soma totais numéricos e strings (bigint do PostgREST)', () => {
    expect(somaTotal(linhas)).toBe(20);
  });
  it('lista vazia = 0 e valores inválidos contam como 0', () => {
    expect(somaTotal([])).toBe(0);
    expect(somaTotal([linha({ total: 'abc' }), linha({ total: '4' })])).toBe(4);
  });
  it('string numérica grande é somada como número', () => {
    expect(somaTotal([linha({ total: '9007199254740' }), linha({ total: 1 })])).toBe(9007199254741);
  });
});

describe('agregar', () => {
  it('agrupa por tipo, somando entre funcionários, e ordena do maior para o menor', () => {
    const r = agregar(linhas, (l) => String(l.tipo_id), (l) => l.descricao, (l) => l.grupo);
    expect(r).toEqual([
      { chave: '2', rotulo: 'VISITAS - B', grupo: 'VISITAS', total: 10, tempo: 0 },
      { chave: '3', rotulo: 'ENCAMINHAMENTOS', grupo: 'OUTROS', total: 5, tempo: 0 },
      { chave: '1', rotulo: 'INCLUSÃO - A', grupo: 'INCLUSÃO', total: 5, tempo: 0 },
    ]);
  });

  it('empate no total é desempatado pelo rótulo (pt-BR)', () => {
    const r = agregar(linhas, (l) => String(l.tipo_id), (l) => l.descricao);
    expect(r.map((x) => x.rotulo).slice(1)).toEqual(['ENCAMINHAMENTOS', 'INCLUSÃO - A']);
  });

  it('agrupa por funcionário e por CRAS', () => {
    const f = agregar(linhas, (l) => l.funcionario_id, (l) => l.funcionario_nome);
    expect(f.map((x) => [x.rotulo, x.total])).toEqual([
      ['Bruno', 12],
      ['Ana', 8],
    ]);
    expect(f[0].grupo).toBeUndefined();
    const c = agregar(linhas, (l) => l.cras_id, (l) => l.cras_nome);
    expect(c.map((x) => [x.rotulo, x.total])).toEqual([
      ['CRAS I', 10],
      ['CRAS II', 10],
    ]);
  });

  it('a soma dos agregados é igual ao total geral', () => {
    const r = agregar(linhas, (l) => l.funcionario_id, (l) => l.funcionario_nome);
    expect(r.reduce((s, x) => s + x.total, 0)).toBe(somaTotal(linhas));
  });

  it('lista vazia retorna vazio', () => {
    expect(agregar([], (l) => l.cras_id, (l) => l.cras_nome)).toEqual([]);
  });
});

describe('tempo (v2)', () => {
  it('agregar soma tempo_total_segundos (string ou número; null = 0)', () => {
    const r = agregar(
      [
        linha({ tipo_id: 1, tempo_total_segundos: '120' }),
        linha({ tipo_id: 1, funcionario_id: 'f2', tempo_total_segundos: 60 }),
        linha({ tipo_id: 2, tempo_total_segundos: null }),
      ],
      (l) => String(l.tipo_id),
      (l) => l.descricao,
    );
    expect(r.find((x) => x.chave === '1')?.tempo).toBe(180);
    expect(r.find((x) => x.chave === '2')?.tempo).toBe(0);
  });

  it('resumoTempo conta cada atendimento uma vez e ignora os sem tempo na média', () => {
    expect(resumoTempo([{ duracao_segundos: 100 }, { duracao_segundos: 50 }, { duracao_segundos: null }, {}])).toEqual({
      totalSegundos: 150,
      comTempo: 2,
      mediaSegundos: 75,
    });
    expect(resumoTempo([])).toEqual({ totalSegundos: 0, comTempo: 0, mediaSegundos: 0 });
    expect(resumoTempo([{ duracao_segundos: 1 }, { duracao_segundos: 2 }]).mediaSegundos).toBe(2); // 1.5 arredonda
  });

  it('tempoPorChave agrupa por funcionário', () => {
    const m = tempoPorChave(
      [
        { f: 'a', duracao_segundos: 10 },
        { f: 'a', duracao_segundos: 30 },
        { f: 'b', duracao_segundos: null },
      ],
      (x) => x.f,
    );
    expect(m.get('a')).toEqual({ totalSegundos: 40, comTempo: 2, mediaSegundos: 20 });
    expect(m.get('b')).toEqual({ totalSegundos: 0, comTempo: 0, mediaSegundos: 0 });
  });
});
