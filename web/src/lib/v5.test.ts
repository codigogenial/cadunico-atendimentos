import { describe, expect, it } from 'vitest';
import { alvoAjustado, alvoMesAjustado, feriadosNacionais, formatarDecimal, pascoa, periodoEncerrado } from './gestao';
import { formatarVariacao, lerParametrosRelatorio, montarRelatorioMensal, nomeArquivoRelatorio, somarMeses, variacao } from './relatorioMensal';
import { TRANSICOES, agruparRoteiro, linhaTextoPuro, pareceDadoPessoal, podeComentarMelhoria, podeEditarComentario, podeReabrir, validarTransicao } from './melhorias';
import { compararVersoes, linhasParaLista, validarVersao, rascunhoDaVersao } from './novidades';
import type { LinhaResumoMensal, Melhoria } from './types';

describe('gestão v5', () => {
  it('meta ajustada 200 × 17 ÷ 22 = 154,5 sem arredondamento duplo (G-E1)', () => {
    const l = { alvo: 200, alvo_ajustado: 154.55, dias_disponiveis_mes: 17, dias_disponiveis_periodo: 17, dias_uteis_mes: 22 };
    expect(formatarDecimal(alvoMesAjustado(l))).toBe('154,5');
    expect(formatarDecimal(alvoAjustado(l))).toBe('154,5');
    // Sem dias_uteis_mes (banco antigo): usa o valor do servidor.
    expect(alvoAjustado({ ...l, dias_uteis_mes: null })).toBe(154.55);
  });

  it('período encerrado: meta no mês seguinte; ausência/feriado após o dia 5 do mês seguinte', () => {
    expect(periodoEncerrado('meta', '2026-11-15', '2026-12-01')).toBe(true);
    expect(periodoEncerrado('meta', '2026-12-15', '2026-12-28')).toBe(false);
    expect(periodoEncerrado('ausencia', '2026-11-20', '2026-12-05')).toBe(false);
    expect(periodoEncerrado('ausencia', '2026-11-20', '2026-12-06')).toBe(true);
  });

  it('Páscoa e feriados nacionais (sem API externa)', () => {
    expect(pascoa(2026)).toBe('2026-04-05');
    expect(pascoa(2027)).toBe('2027-03-28');
    const f = feriadosNacionais(2027);
    expect(f.find((x) => x.descricao === 'Sexta-feira Santa')).toEqual({ data: '2027-03-26', descricao: 'Sexta-feira Santa', recorrente: false });
    expect(f.filter((x) => x.recorrente)).toHaveLength(9);
    expect(f.some((x) => x.data === '2027-11-20')).toBe(true);
  });
});

describe('relatório mensal', () => {
  it('parâmetros: mês inválido/futuro vira o anterior/atual; coordenador forçado ao seu CRAS', () => {
    const hoje = '2026-12-28';
    expect(lerParametrosRelatorio(new URLSearchParams('mes=2026-11&cras=todos'), hoje, null)).toEqual({ mes: '2026-11-01', cras: null, anexo: false });
    expect(lerParametrosRelatorio(new URLSearchParams('mes=xx'), hoje, null).mes).toBe('2026-11-01');
    expect(lerParametrosRelatorio(new URLSearchParams('mes=2027-03'), hoje, null).mes).toBe('2026-12-01');
    expect(lerParametrosRelatorio(new URLSearchParams('cras=22222222-2222-2222-2222-222222222222&anexo=1'), hoje, 'c-meu')).toMatchObject({ cras: 'c-meu', anexo: true });
    expect(somarMeses('2026-01-01', -1)).toBe('2025-12-01');
    expect(somarMeses('2026-12-01', -12)).toBe('2025-12-01');
  });

  it('variação: "—" sem base; sinais', () => {
    expect(formatarVariacao(variacao(300, 240))).toBe('+25%');
    expect(formatarVariacao(variacao(90, 100))).toBe('−10%');
    expect(formatarVariacao(variacao(10, 0))).toBe('—');
    expect(formatarVariacao(variacao(10, null))).toBe('—');
  });

  it('nome do arquivo sem acentos/espaços', () => {
    expect(nomeArquivoRelatorio('2026-12-01', 'CRAS I')).toBe('relatorio_mensal_2026-12_CRAS-I.csv');
    expect(nomeArquivoRelatorio('2026-12-01', 'CRAS São José')).toBe('relatorio_mensal_2026-12_CRAS-Sao-Jose.csv');
    expect(nomeArquivoRelatorio('2026-12-01', null)).toBe('relatorio_mensal_2026-12_Todos.csv');
  });

  it('agrupa tipos sob o grupo e soma equipe', () => {
    const l = (mes: string, nivel: string, x: Partial<LinhaResumoMensal>, a: number): LinhaResumoMensal => ({
      mes, nivel: nivel as LinhaResumoMensal['nivel'], cras_id: null, cras_nome: null, grupo: null, tipo_id: null, descricao: null, marcador: null,
      atendimentos: a, familias: a - 1, sem_identificacao: 0, segundos: 0, com_tempo: 0, ...x,
    });
    const r = montarRelatorioMensal(
      [l('2026-12-01', 'total', {}, 10), l('2026-12-01', 'grupo', { grupo: 'BPC' }, 4), l('2026-12-01', 'tipo', { grupo: 'BPC', tipo_id: 2, descricao: 'BPC - INCLUSÃO' }, 4), l('2026-11-01', 'grupo', { grupo: 'BPC' }, 2)],
      [{ cras_id: 'c1', cras_nome: 'CRAS I', servidores: 2, dias_disponiveis: 40, dias_ausencia: 2, ausencias_por_categoria: { ferias: 2 }, meta_ajustada: 100, realizado_meta: 50, atendimentos_por_servidor_dia: 0.25, correcoes_aprovadas: 1, correcoes_pendentes: 0 }],
      '2026-12-01',
    );
    expect(r.grupos[0]).toMatchObject({ grupo: 'BPC', atual: { atendimentos: 4 }, anterior: { atendimentos: 2 } });
    expect(r.grupos[0].tipos[0].descricao).toBe('BPC - INCLUSÃO');
    expect(r.equipe).toMatchObject({ servidores: 2, pctMeta: 50, ausenciasPorCategoria: { ferias: 2 } });
    expect(r.total.anoAnterior).toBeNull();
  });
});

describe('melhorias', () => {
  const base = { id: 'x', numero: 1, solicitante_id: 'ana', estado: 'recebida', previsao: null, prioridade_final: null, como_testar: null, ordem: 0, created_at: '2026-12-01T00:00:00Z', entregue_em: null } as unknown as Melhoria;
  const vazio = { comentario: '', previsao: '', prioridade: '' as const, comoTestar: '', duplicadaDe: '' };

  it('transições e exigências espelham o servidor', () => {
    expect(TRANSICOES.em_testes).not.toContain('entregue');
    expect(validarTransicao(base, 'em_testes', vazio)).toMatch(/não permitida/);
    expect(validarTransicao(base, 'recusada', vazio)).toBe('Informe a justificativa da recusa.');
    expect(validarTransicao(base, 'aguardando_informacao', vazio)).toBe('Informe a pergunta ao solicitante.');
    expect(validarTransicao(base, 'planejada', vazio)).toBe('Informe a versão ou o mês previsto.');
    expect(validarTransicao(base, 'planejada', { ...vazio, previsao: 'v6' })).toBe('Informe a prioridade final.');
    expect(validarTransicao(base, 'planejada', { ...vazio, previsao: 'v6', prioridade: 'alta' })).toBeNull();
    expect(validarTransicao({ ...base, estado: 'em_desenvolvimento' }, 'em_testes', vazio)).toBe('Informe como testar.');
  });

  it('reabrir até 30 dias; editar comentário até 15 min', () => {
    const entregue = { ...base, estado: 'entregue' as const, entregue_em: '2026-12-01T12:00:00Z' };
    expect(podeReabrir(entregue, 'ana', new Date('2026-12-30T12:00:00Z'))).toBe(true);
    expect(podeReabrir(entregue, 'ana', new Date('2027-01-01T12:00:00Z'))).toBe(false);
    expect(podeReabrir(entregue, 'bruno', new Date('2026-12-02T12:00:00Z'))).toBe(false);
    const ev = { autor_id: 'ana', tipo: 'comentario' as const, oculto: false, created_at: '2026-12-28T12:00:00Z' };
    expect(podeEditarComentario(ev, 'ana', new Date('2026-12-28T12:14:00Z'))).toBe(true);
    expect(podeEditarComentario(ev, 'ana', new Date('2026-12-28T12:16:00Z'))).toBe(false);
    expect(podeEditarComentario({ ...ev, oculto: true }, 'ana', new Date('2026-12-28T12:01:00Z'))).toBe(false);
  });

  it('quem comenta espelha comentar_melhoria: coordenador também no roteiro de outro CRAS (regressão v5)', () => {
    const m = { solicitante_id: 'ana', cras_id: 'c1', estado: 'recebida' as const };
    const coordC1 = { id: 'cc1', papel: 'coordenador', cras_id: 'c1' };
    const coordC2 = { id: 'cc2', papel: 'coordenador', cras_id: 'c2' };
    const func = { id: 'bia', papel: 'funcionario', cras_id: 'c1' };
    expect(podeComentarMelhoria(m, { id: 'adm', papel: 'admin', cras_id: null })).toBe(true);
    expect(podeComentarMelhoria(m, { id: 'ana', papel: 'funcionario', cras_id: 'c1' })).toBe(true);
    expect(podeComentarMelhoria(m, coordC1)).toBe(true);
    expect(podeComentarMelhoria(m, coordC2)).toBe(false);
    expect(podeComentarMelhoria(m, func)).toBe(false);
    for (const estado of ['planejada', 'em_desenvolvimento', 'em_testes', 'entregue'] as const) {
      expect(podeComentarMelhoria({ ...m, estado }, coordC2)).toBe(true);
      expect(podeComentarMelhoria({ ...m, estado }, func)).toBe(false); // funcionário vê o roteiro, mas não comenta
    }
    expect(podeComentarMelhoria({ ...m, cras_id: null }, { ...coordC1, cras_id: null })).toBe(false);
    expect(podeComentarMelhoria(m, null)).toBe(false);
  });

  it('heurística de dado pessoal e texto puro para Markdown', () => {
    expect(pareceDadoPessoal('CPF 123.456.789-09')).toBe(true);
    expect(pareceDadoPessoal('NIS 12345678901')).toBe(true);
    expect(pareceDadoPessoal('ligar (88) 99999-1234')).toBe(true);
    expect(pareceDadoPessoal('Relatório de 15/03/2026 com 200 atendimentos')).toBe(false);
    expect(linhaTextoPuro('[clique](javascript:x)\n<b>')).toBe('\\[clique\\]\\(javascript:x\\) \\<b\\>');
  });

  it('roteiro: próximas por previsão e entregues só dos últimos 60 dias', () => {
    const mk = (n: number, estado: string, extra: Partial<Melhoria> = {}) => ({ ...base, id: `m${n}`, numero: n, estado, ...extra }) as Melhoria;
    const r = agruparRoteiro(
      [
        mk(1, 'planejada', { previsao: 'v7', prioridade_final: 'baixa' }),
        mk(2, 'planejada', { previsao: 'v6', prioridade_final: 'baixa' }),
        mk(3, 'planejada', { previsao: 'v6', prioridade_final: 'urgente' }),
        mk(4, 'entregue', { entregue_em: '2026-12-01T00:00:00Z' }),
        mk(5, 'entregue', { entregue_em: '2026-09-01T00:00:00Z' }),
        mk(6, 'recusada'),
      ],
      new Date('2026-12-28T12:00:00Z'),
    );
    expect(r.proximas.map((g) => [g.previsao, g.itens.map((i) => i.numero)])).toEqual([['v6', [3, 2]], ['v7', [1]]]);
    expect(r.entregues.map((i) => i.numero)).toEqual([4]);
  });
});

describe('novidades', () => {
  it('versões ordenadas, itens por linha e validação de limites', () => {
    expect(['v5', 'v10', 'v6.1', 'v6'].sort(compararVersoes)).toEqual(['v10', 'v6.1', 'v6', 'v5']);
    expect(linhasParaLista('- um\n\n• dois\n três ')).toEqual(['um', 'dois', 'três']);
    const r = rascunhoDaVersao(null);
    expect(validarVersao({ ...r, numero: '6', titulo: 'Versão', resumo: 'x' })).toMatch(/Número de versão inválido/);
    expect(validarVersao({ ...r, numero: 'v6', titulo: 'Versão seis', resumo: 'Resumo' })).toBeNull();
    expect(validarVersao({ ...r, numero: 'v6', titulo: 'Versão seis', resumo: 'Resumo', mudancas: { ...r.mudancas, atencao: 'x'.repeat(301) } })).toMatch(/até 300/);
  });
});
