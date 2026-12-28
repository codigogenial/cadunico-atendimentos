import { beforeEach, describe, expect, it, vi } from 'vitest';

// Sem rede: o cliente Supabase é substituído por um mock.
const rpc = vi.hoisted(() => vi.fn());
vi.mock('./supabase', () => ({ supabase: { rpc } }));

import { buscarTodos, nomesTipos, salvarAtendimento } from './dados';
import type { AtendimentoDetalhado, AtendimentoInsert } from './types';

const campos: AtendimentoInsert = {
  data: '2026-12-28',
  nis: null,
  codigo_familiar: null,
  nome_rf: 'Maria',
  endereco: null,
  referencia: null,
  contato: null,
  observacoes: null,
  acoes_realizadas: null,
};

beforeEach(() => rpc.mockReset());

describe('salvarAtendimento (RPC salvar_atendimento)', () => {
  it('criação: chama a RPC com p_id null, sem funcionario_id/cras_id, e devolve o id', async () => {
    rpc.mockResolvedValue({ data: 'novo-id', error: null });
    await expect(salvarAtendimento(campos, [1, 2], null)).resolves.toBe('novo-id');
    expect(rpc).toHaveBeenCalledWith('salvar_atendimento', { p_id: null, p_dados: campos, p_tipos: [1, 2] });
    const dados = rpc.mock.calls[0][1].p_dados;
    expect(dados).not.toHaveProperty('funcionario_id');
    expect(dados).not.toHaveProperty('cras_id');
  });

  it('edição: envia o id existente', async () => {
    rpc.mockResolvedValue({ data: 'a1', error: null });
    await salvarAtendimento(campos, [3], 'a1', [1]);
    expect(rpc.mock.calls[0][1]).toMatchObject({ p_id: 'a1', p_tipos: [3] });
  });

  it('propaga o erro do servidor', async () => {
    const erro = { code: 'P0001', message: 'Atendimento não encontrado ou fora do prazo de edição.' };
    rpc.mockResolvedValue({ data: null, error: erro });
    await expect(salvarAtendimento(campos, [1], 'a1')).rejects.toBe(erro);
  });

  it('resposta sem id vira erro em português', async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    await expect(salvarAtendimento(campos, [1], null)).rejects.toThrow(/Resposta inesperada/);
  });
});

describe('buscarTodos', () => {
  it('pagina de 1000 em 1000 até receber um lote incompleto', async () => {
    const chamadas: [number, number][] = [];
    const montar = vi.fn(async (de: number, ate: number) => {
      chamadas.push([de, ate]);
      const n = de < 2000 ? 1000 : 5;
      return { data: Array.from({ length: n }, (_, i) => de + i), error: null };
    });
    const todos = await buscarTodos<number>(montar);
    expect(todos).toHaveLength(2005);
    expect(chamadas).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999],
    ]);
  });

  it('respeita o limite máximo', async () => {
    const montar = vi.fn(async () => ({ data: Array(1000).fill(0), error: null }));
    expect(await buscarTodos(montar, 3000)).toHaveLength(3000);
    expect(montar).toHaveBeenCalledTimes(3);
  });

  it('propaga erro', async () => {
    await expect(buscarTodos(async () => ({ data: null, error: new Error('x') }))).rejects.toThrow('x');
  });
});

describe('nomesTipos', () => {
  it('ordena em pt-BR e usa fallback quando o tipo não veio no embed', () => {
    const a = {
      atendimento_tipos: [
        { tipo_id: 1, tipos_atendimento: { descricao: 'VISITAS', grupo: 'V' } },
        { tipo_id: 2, tipos_atendimento: { descricao: 'ÁGUA', grupo: 'A' } },
        { tipo_id: 9, tipos_atendimento: null },
      ],
    } as unknown as AtendimentoDetalhado;
    expect(nomesTipos(a)).toEqual(['ÁGUA', 'Tipo 9', 'VISITAS']);
  });
});
