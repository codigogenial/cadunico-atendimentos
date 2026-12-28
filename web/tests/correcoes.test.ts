import { describe, expect, it } from 'vitest';
import { camposAlterados, diferencas, tiposAlterados, ultimaPorAtendimento, validarMotivo } from '../src/lib/correcoes';
import type { AtendimentoDetalhado, SolicitacaoCorrecao } from '../src/lib/types';

const original = {
  data: '2026-12-20',
  nis: null,
  codigo_familiar: '123',
  nome_rf: 'Maria  ',
  endereco: 'Rua A',
  referencia: null,
  contato: null,
  observacoes: '',
  acoes_realizadas: null,
};

describe('camposAlterados', () => {
  it('só as chaves que mudaram (trim e vazio = null)', () => {
    expect(
      camposAlterados(original, { ...original, nome_rf: 'Maria', observacoes: null, data: '2026-12-21', endereco: null }),
    ).toEqual({ data: '2026-12-21', endereco: null });
  });
  it('sem mudanças → objeto vazio', () => {
    expect(camposAlterados(original, { ...original, nome_rf: 'Maria' })).toEqual({});
  });
});

describe('tiposAlterados', () => {
  it('null quando o conjunto é igual (ordem não importa)', () => {
    expect(tiposAlterados([1, 2], [2, 1])).toBeNull();
    expect(tiposAlterados([1, 2], [1, 3])).toEqual([1, 3]);
    expect(tiposAlterados([1], [1, 1])).toBeNull();
  });
});

function sol(p: Partial<SolicitacaoCorrecao>): SolicitacaoCorrecao {
  return {
    id: 's1',
    atendimento_id: 'a1',
    solicitante_id: 'u1',
    tipo: 'alteracao',
    motivo: 'Data errada',
    dados_propostos: null,
    tipos_propostos: null,
    status: 'pendente',
    revisor_id: null,
    resposta: null,
    revisado_em: null,
    created_at: '2026-12-28T10:00:00Z',
    ...p,
  };
}

describe('diferencas', () => {
  const at = {
    ...original,
    id: 'a1',
    atendimento_tipos: [{ tipo_id: 1, tipos_atendimento: null }],
  } as unknown as AtendimentoDetalhado;
  const nome = (id: number) => (({ 1: 'TIPO UM', 2: 'TIPO DOIS' }) as Record<number, string>)[id] ?? `Tipo ${id}`;

  it('mostra atual × proposto formatados (data dd/mm/aaaa) e tipos por nome', () => {
    const l = diferencas(sol({ dados_propostos: { data: '2026-12-21', contato: '88 9999' }, tipos_propostos: [1, 2] }), at, nome);
    expect(l).toEqual([
      { chave: 'data', rotulo: 'Data', atual: '20/12/2026', proposto: '21/12/2026' },
      { chave: 'contato', rotulo: 'Contato', atual: '—', proposto: '88 9999' },
      { chave: 'tipos', rotulo: 'Tipos de atendimento', atual: 'TIPO UM', proposto: 'TIPO DOIS; TIPO UM' },
    ]);
  });

  it('usa o snapshot quando o atendimento não existe mais (ou já foi revisado)', () => {
    const snapshot = { nome_rf: 'Ana', tipos: [2] };
    const l = diferencas(sol({ atendimento_id: null, dados_propostos: { nome_rf: 'Ana Maria' }, tipos_propostos: [1], snapshot }), null, nome);
    expect(l[0]).toMatchObject({ atual: 'Ana', proposto: 'Ana Maria' });
    expect(l[1]).toMatchObject({ atual: 'TIPO DOIS', proposto: 'TIPO UM' });
    const r = diferencas(sol({ status: 'aprovada', dados_propostos: { nome_rf: 'X' }, snapshot }), at, nome);
    expect(r[0].atual).toBe('Ana');
  });

  it('exclusão não tem tabela de diferenças', () => {
    expect(diferencas(sol({ tipo: 'exclusao' }), at, nome)).toEqual([]);
  });
});

describe('ultimaPorAtendimento / validarMotivo', () => {
  it('fica com a mais recente de cada atendimento', () => {
    const m = ultimaPorAtendimento([
      sol({ id: 'velha', created_at: '2026-12-01T00:00:00Z', status: 'rejeitada' }),
      sol({ id: 'nova', created_at: '2026-12-02T00:00:00Z' }),
      sol({ id: 'orfa', atendimento_id: null }),
    ]);
    expect(m.get('a1')?.id).toBe('nova');
    expect(m.size).toBe(1);
  });
  it('motivo entre 5 e 1000 caracteres', () => {
    expect(validarMotivo('   abc ')).toMatch(/mínimo/);
    expect(validarMotivo('abcde')).toBeNull();
    expect(validarMotivo('a'.repeat(1001))).toMatch(/máximo/);
  });
});
