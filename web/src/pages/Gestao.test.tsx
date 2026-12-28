// @vitest-environment jsdom
(globalThis as unknown as { process: { env: Record<string, string> } }).process.env.TZ = 'America/Fortaleza';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

// Supabase falso: builder encadeável que registra as operações (sem rede).
type Filtro = [string, string, unknown];
interface Estado { tabela: string; op: string; dados: unknown; filtros: Filtro[]; range: [number, number] | null; head: boolean }
const m = vi.hoisted(() => ({
  papel: 'admin' as 'admin' | 'coordenador',
  metas: [] as Record<string, unknown>[],
  desempenho: [] as Record<string, unknown>[],
  dias: [] as unknown[],
  alertas: [] as unknown[],
  diario: [] as unknown[],
  horario: [] as unknown[],
  porTipo: [] as unknown[],
  perfis: [] as unknown[],
  erroRpc: null as null | { code: string; message: string },
  rpcs: [] as { nome: string; params: Record<string, unknown> }[],
  diretas: [] as Estado[],
  csv: [] as { nome: string; conteudo: string }[],
}));

function construtor(tabela: string, executar: (e: Estado) => { data?: unknown; error: unknown; count?: number }) {
  const e: Estado = { tabela, op: 'select', dados: null, filtros: [], range: null, head: false };
  const b: Record<string, unknown> = {};
  const enc = (f: (...a: unknown[]) => void) => (...a: unknown[]) => {
    f(...a);
    return b;
  };
  b.select = enc((_c, o) => (e.head = !!(o as { head?: boolean } | undefined)?.head));
  b.order = enc(() => {});
  b.limit = enc(() => {});
  b.not = enc(() => {});
  for (const op of ['eq', 'in', 'gte', 'lte']) b[op] = enc((c, v) => e.filtros.push([op, c as string, v]));
  b.range = enc((de, ate) => (e.range = [de as number, ate as number]));
  for (const op of ['insert', 'update', 'delete', 'upsert']) b[op] = enc((d) => ((e.op = op), (e.dados = d)));
  b.then = (ok: (v: unknown) => unknown, erro: (v: unknown) => unknown) => Promise.resolve().then(() => executar(e)).then(ok, erro);
  return b;
}

function filtrar(lista: Record<string, unknown>[], filtros: Filtro[]) {
  return lista.filter((l) => filtros.every(([op, c, v]) => (op === 'eq' ? l[c] === v : op === 'in' ? (v as unknown[]).includes(l[c]) : true)));
}

const RPC_ESCRITA = ['salvar_meta', 'salvar_metas_lote', 'excluir_meta'];

vi.mock('../lib/supabase', () => ({
  supabase: {
    from: (tabela: string) =>
      construtor(tabela, (e) => {
        if (e.op !== 'select') {
          m.diretas.push(e);
          return { data: null, error: { code: '42501', message: 'permission denied' } };
        }
        if (tabela === 'metas') return { data: filtrar(m.metas, e.filtros), error: null };
        if (tabela === 'perfis') return { data: m.perfis, error: null };
        if (tabela === 'atendimentos' && e.head) return { data: null, count: 30, error: null };
        if (tabela === 'cras') return { data: [{ id: 'c1', nome: 'CRAS I', ativo: true, created_at: '' }, { id: 'c2', nome: 'CRAS II', ativo: true, created_at: '' }], error: null };
        if (tabela === 'tipos_atendimento') return { data: [{ id: 3, grupo: 'G', descricao: 'INCLUSÃO', ordem: 0, ativo: true }], error: null };
        return { data: [], error: null };
      }),
    rpc: (nome: string, params: Record<string, unknown>) => {
      m.rpcs.push({ nome, params });
      return construtor(nome, (e) => {
        if (RPC_ESCRITA.includes(nome)) {
          if (m.erroRpc) return { data: null, error: m.erroRpc };
          return { data: nome === 'salvar_metas_lote' ? (params.p_metas as unknown[]).length : nome === 'salvar_meta' ? 'nova' : null, error: null };
        }
        const dados =
          nome === 'desempenho_diario' ? m.diario
          : nome === 'desempenho_horario' ? m.horario
          : nome === 'desempenho_metas' ? m.desempenho
          : nome === 'dias_disponiveis' ? m.dias
          : nome === 'alertas_gestao' ? m.alertas
          : nome === 'relatorio_atendimentos' ? m.porTipo
          : [];
        return { data: e.range && e.range[0] > 0 ? [] : dados, error: null };
      });
    },
  },
  mensagemErro: (e: { message?: string }) => e?.message ?? 'erro',
}));
vi.mock('../lib/auth', () => ({
  useAuth: () => ({
    perfil:
      m.papel === 'admin'
        ? { id: 'adm', nome: 'Admin', papel: 'admin', cras_id: null, ativo: true, created_at: '' }
        : { id: 'coord', nome: 'Carla Coord', papel: 'coordenador', cras_id: 'c1', ativo: true, created_at: '' },
  }),
}));
vi.mock('../lib/csv', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/csv')>()),
  baixarCSV: (nome: string, conteudo: string) => m.csv.push({ nome, conteudo }),
}));

import Gestao from './Gestao';
import RelatorioGestao from './RelatorioGestao';

const perfil = (id: string, nome: string, papel = 'funcionario', cras = 'c1') => ({ id, nome, email: null, cras_id: cras, papel, ativo: true, created_at: '', avatar_path: null });
const linha = (dia: string, func: string, nome: string, atend: number, seg: number) => ({ dia, funcionario_id: func, funcionario_nome: nome, cras_id: 'c1', cras_nome: 'CRAS I', atendimentos: String(atend), segundos: String(seg) });
const meta = (id: string, func: string, mes: string, indicador: string, alvo: number, obs: string | null = null) =>
  ({ id, funcionario_id: func, mes, indicador, tipo_id: null, grupo: null, alvo, observacao: obs, ativo: true });

const URL_PADRAO = '/gestao?inicio=2026-12-01&fim=2026-12-04';

function abrir(url = URL_PADRAO) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/gestao" element={<Gestao />} />
        <Route path="/gestao/relatorio" element={<RelatorioGestao />} />
      </Routes>
    </MemoryRouter>,
  );
}

async function abrirMetas(user: ReturnType<typeof userEvent.setup>, url = URL_PADRAO) {
  abrir(url);
  await user.click(await screen.findByRole('tab', { name: 'Metas' }));
  return (await screen.findByRole('heading', { name: 'Metas individuais' })).closest('section') as HTMLElement;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-28T12:00:00-03:00'));
  m.papel = 'admin';
  m.rpcs = [];
  m.diretas = [];
  m.csv = [];
  m.erroRpc = null;
  m.perfis = [perfil('ana', 'Ana'), perfil('bruno', 'Bruno'), perfil('coord', 'Carla Coord', 'coordenador'), perfil('zeca', 'Zeca', 'funcionario', 'c2')];
  m.metas = [meta('m-ana', 'ana', '2026-12-01', 'atendimentos', 230)];
  // desempenho_metas (fonte única): Ana 230 no mês de 23 dias úteis → 01–04/12 (4 dias disponíveis) = 40.
  // Bruno: 200 no mês de 22 dias, 5 dias de férias → meta ajustada 200 × 17 ÷ 22 = 154,5 (G-E1).
  m.desempenho = [
    {
      meta_id: 'm-ana', funcionario_id: 'ana', funcionario_nome: 'Ana', cras_id: 'c1', cras_nome: 'CRAS I', mes: '2026-12-01', indicador: 'atendimentos',
      tipo_id: null, grupo: null, alvo: 230, dias_disponiveis_mes: 23, dias_disponiveis_periodo: 4, dias_ausencia_periodo: 0, ausencias_resumo: null,
      alvo_ajustado: 40, realizado: 42, percentual: 105, projecao: null, status: 'atingida', dias_uteis_mes: 23,
    },
    {
      meta_id: 'm-bruno', funcionario_id: 'bruno', funcionario_nome: 'Bruno', cras_id: 'c1', cras_nome: 'CRAS I', mes: '2026-12-01', indicador: 'atendimentos',
      tipo_id: null, grupo: null, alvo: 200, dias_disponiveis_mes: 17, dias_disponiveis_periodo: 17, dias_ausencia_periodo: 5, ausencias_resumo: '5 dias (Férias)',
      alvo_ajustado: 154.55, realizado: 5, percentual: 3.2, projecao: null, status: 'abaixo', dias_uteis_mes: 22,
    },
  ];
  m.dias = [
    { dia: '2026-12-01', funcionario_id: 'ana', util: true, feriado: null, ausencia: null, disponivel: 1, base: 1 },
    { dia: '2026-12-02', funcionario_id: 'ana', util: true, feriado: null, ausencia: null, disponivel: 1, base: 1 },
  ];
  m.alertas = [];
  m.diario = [linha('2026-12-01', 'ana', 'Ana', 20, 3600), linha('2026-12-02', 'ana', 'Ana', 22, 3600), linha('2026-12-02', 'bruno', 'Bruno', 5, 0)];
  m.horario = [{ dia_semana: 2, hora: 9, atendimentos: 30 }];
  m.porTipo = [{ tipo_id: 3, grupo: 'G', descricao: 'INCLUSÃO', cras_id: 'c1', cras_nome: 'CRAS I', funcionario_id: 'ana', funcionario_nome: 'Ana', total: '42', tempo_total_segundos: '7200' }];
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('Gestão — desempenho (v5: desempenho_metas como fonte única)', () => {
  it('chama os RPCs com o período da URL e mostra meta ajustada, dias disponíveis e ausências', async () => {
    abrir();
    expect(await screen.findByText('Total de atendimentos')).toBeTruthy();
    const params = { p_inicio: '2026-12-01', p_fim: '2026-12-04', p_cras: null, p_funcionario: null };
    expect(m.rpcs.find((r) => r.nome === 'desempenho_diario')?.params).toEqual(params);
    expect(m.rpcs.find((r) => r.nome === 'desempenho_metas')?.params).toEqual(params);
    expect(m.rpcs.some((r) => r.nome === 'dias_disponiveis')).toBe(true);
    expect(m.rpcs.some((r) => r.nome === 'relatorio_atendimentos')).toBe(true);
    expect(screen.getByText('% da meta (geral)')).toBeTruthy();
    expect(screen.getByText('% de atendimentos com tempo registrado')).toBeTruthy();
    // Metas no período: meta ajustada 154,5 (sem arredondamento duplo) e "5 dias (Férias)".
    const metas = (screen.getByRole('heading', { name: 'Metas no período' }).nextElementSibling as HTMLElement) ?? document.body;
    expect(within(metas).getAllByText('154,5').length).toBeGreaterThan(0);
    expect(within(metas).getAllByText(/5 dias \(Férias\)/).length).toBeGreaterThan(0);
    // Tabela de desempenho: Ana 42 de 40 → 105%.
    const tabela = screen.getByRole('table', { name: /Desempenho por funcionário/ });
    const ana = within(tabela).getByRole('rowheader', { name: /^Ana/ }).closest('tr') as HTMLElement;
    expect(within(ana).getByText('42')).toBeTruthy();
    expect(within(ana).getByText('105%')).toBeTruthy();
    expect(screen.queryByText(/ainda não são descontados/)).toBeNull();
    // Nenhuma escrita direta em tabelas.
    expect(m.diretas).toHaveLength(0);
  });

  it('"Precisa de atenção": uma chamada ao abrir; vazio mostra "Nada exige atenção agora."', async () => {
    abrir();
    expect(await screen.findByText('Nada exige atenção agora.')).toBeTruthy();
    const chamadas = m.rpcs.filter((r) => r.nome === 'alertas_gestao');
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0].params).toEqual({ p_cras: null });
  });

  it('alerta de meta em risco com texto "faltam N em M dias úteis → K por dia"', async () => {
    m.alertas = [
      { tipo: 'meta_em_risco', funcionario_id: 'ana', funcionario_nome: 'Ana', cras_id: 'c1', cras_nome: 'CRAS I', valor: 80, referencia: 100, detalhe: { faltam: 60, dias_restantes: 10, por_dia: 6 } },
    ];
    abrir();
    expect(await screen.findByText('Ana: em risco (projeção 80 de 100)')).toBeTruthy();
    expect(screen.getByText('Faltam 60 atendimentos em 10 dias úteis → 6 por dia.')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Ver detalhe/ })).toBeTruthy();
  });

  it('tabela ordenável pelo cabeçalho (aria-sort)', async () => {
    const user = userEvent.setup();
    abrir();
    const tabela = await screen.findByRole('table', { name: /Desempenho por funcionário/ });
    await user.click(within(tabela).getByRole('button', { name: /Funcionário/ }));
    expect(within(tabela).getByRole('columnheader', { name: /Funcionário/ }).getAttribute('aria-sort')).toBe('ascending');
  });

  it('exporta CSV de desempenho, metas do período e série diária (separador ;, BOM)', async () => {
    const user = userEvent.setup();
    abrir();
    await user.click(await screen.findByRole('button', { name: 'Desempenho (CSV)' }));
    await user.click(screen.getByRole('button', { name: 'Metas no período (CSV)' }));
    await user.click(screen.getByRole('button', { name: 'Série diária (CSV)' }));
    const [desempenho, metas, diario] = m.csv;
    expect(desempenho.nome).toBe('desempenho_2026-12-01_a_2026-12-04.csv');
    expect(desempenho.conteudo.startsWith('\uFEFF')).toBe(true);
    expect(desempenho.conteudo).toContain('Funcionário;CRAS;Atendimentos;Dias disponíveis;Ausências;Meta ajustada do período');
    expect(desempenho.conteudo).toMatch(/\r\nAna;CRAS I;42;/);
    expect(metas.nome).toBe('metas_periodo_2026-12-01_a_2026-12-04.csv');
    expect(metas.conteudo).toContain('154,5');
    expect(metas.conteudo).toContain('5 dias (Férias)');
    expect(diario.conteudo).toContain('01/12/2026;terça-feira;20');
  });

  it('links dos relatórios levam os filtros', async () => {
    abrir();
    expect((await screen.findByRole('link', { name: 'Relatório para impressão / PDF' })).getAttribute('href')).toBe('/gestao/relatorio?inicio=2026-12-01&fim=2026-12-04');
    expect(screen.getByRole('link', { name: 'Relatório mensal' }).getAttribute('href')).toBe('/gestao/relatorio-mensal?mes=2026-12&cras=todos');
  });

  it('período acima de 366 dias não consulta o desempenho', async () => {
    abrir('/gestao?inicio=2025-01-01&fim=2026-12-04');
    expect(await screen.findByText('O período máximo é de 366 dias.')).toBeTruthy();
    expect(m.rpcs.filter((r) => r.nome !== 'alertas_gestao')).toHaveLength(0);
  });
});

describe('Gestão — metas (somente via RPC)', () => {
  it('cria meta com salvar_meta (mês = dia 1)', async () => {
    const user = userEvent.setup();
    const secao = await abrirMetas(user);
    await user.click(within(secao).getByRole('button', { name: 'Nova meta' }));
    await user.selectOptions(screen.getByLabelText(/Funcionário \*/), 'bruno');
    await user.type(screen.getByLabelText(/Alvo mensal/), '115');
    await user.click(screen.getByRole('button', { name: 'Salvar meta' }));
    expect(await screen.findByText('Meta criada.')).toBeTruthy();
    expect(m.rpcs.find((r) => r.nome === 'salvar_meta')?.params).toEqual({
      p_id: null, p_funcionario: 'bruno', p_mes: '2026-12-01', p_indicador: 'atendimentos', p_tipo: null, p_grupo: null, p_alvo: 115, p_observacao: null, p_motivo: null,
    });
    expect(m.diretas).toHaveLength(0);
  });

  it('meta duplicada é barrada antes de ir ao banco; erro do banco aparece em português', async () => {
    const user = userEvent.setup();
    const secao = await abrirMetas(user);
    await user.click(within(secao).getByRole('button', { name: 'Nova meta' }));
    await user.selectOptions(screen.getByLabelText(/Funcionário \*/), 'ana');
    await user.type(screen.getByLabelText(/Alvo mensal/), '10');
    await user.click(screen.getByRole('button', { name: 'Salvar meta' }));
    expect(await screen.findByText(/Já existe uma meta deste indicador/)).toBeTruthy();
    expect(m.rpcs.some((r) => r.nome === 'salvar_meta')).toBe(false);

    m.erroRpc = { code: '42501', message: 'Só é possível definir metas para funcionários do seu CRAS.' };
    await user.selectOptions(screen.getByLabelText(/Funcionário \*/), 'bruno');
    await user.click(screen.getByRole('button', { name: 'Salvar meta' }));
    expect(await screen.findByText('Só é possível definir metas para funcionários do seu CRAS.')).toBeTruthy();
  });

  it('copia do mês anterior só as metas que ainda não existem (salvar_metas_lote)', async () => {
    const user = userEvent.setup();
    m.metas.push(meta('nov-ana', 'ana', '2026-11-01', 'atendimentos', 200), meta('nov-bruno', 'bruno', '2026-11-01', 'horas', 80, 'meio período'));
    const secao = await abrirMetas(user);
    await user.click(within(secao).getByRole('button', { name: 'Copiar metas do mês anterior' }));
    expect(await screen.findByText(/1 meta\(s\) copiada\(s\) de novembro de 2026/)).toBeTruthy();
    expect(m.rpcs.find((r) => r.nome === 'salvar_metas_lote')?.params).toEqual({
      p_metas: [{ funcionario_id: 'bruno', mes: '2026-12-01', indicador: 'horas', tipo_id: null, grupo: null, alvo: 80, observacao: 'meio período' }],
      p_motivo: null,
    });
  });

  it('aplica a todos do CRAS: cria para quem não tem e mantém as existentes', async () => {
    const user = userEvent.setup();
    const secao = await abrirMetas(user);
    await user.click(within(secao).getByRole('button', { name: 'Aplicar a todos do CRAS' }));
    const form = screen.getByRole('form', { name: /Aplicar a todos do CRAS/ });
    await user.selectOptions(within(form).getByLabelText(/CRAS/), 'c1');
    await user.type(within(form).getByLabelText(/Alvo mensal/), '200');
    await user.click(within(form).getByRole('button', { name: 'Aplicar meta' }));
    expect(await screen.findByText(/Meta aplicada: 2 criada\(s\), 1 mantida\(s\)/)).toBeTruthy();
    const lote = m.rpcs.find((r) => r.nome === 'salvar_metas_lote')?.params.p_metas as { funcionario_id: string }[];
    expect(lote.map((d) => d.funcionario_id).sort()).toEqual(['bruno', 'coord']);
    expect(m.rpcs.some((r) => r.nome === 'salvar_meta')).toBe(false);
  });

  it('exclui com confirmação via excluir_meta (continua no histórico)', async () => {
    const user = userEvent.setup();
    const secao = await abrirMetas(user);
    await user.click(await within(secao).findByRole('button', { name: 'Excluir meta de Ana (Atendimentos)' }));
    await user.click(screen.getByRole('button', { name: 'Confirmar exclusão' }));
    expect(await screen.findByText('Meta excluída. Ela continua no histórico.')).toBeTruthy();
    expect(m.rpcs.find((r) => r.nome === 'excluir_meta')?.params).toEqual({ p_id: 'm-ana', p_motivo: null });
  });

  it('mês encerrado: admin precisa informar o motivo (10 a 500 caracteres)', async () => {
    const user = userEvent.setup();
    m.metas.push(meta('nov-ana', 'ana', '2026-11-01', 'atendimentos', 200));
    const secao = await abrirMetas(user);
    await user.click(within(secao).getByRole('button', { name: 'Mês anterior' }));
    const motivo = await within(secao).findByLabelText(/Motivo da alteração/);
    await user.click(await within(secao).findByRole('button', { name: 'Excluir meta de Ana (Atendimentos)' }));
    await user.click(screen.getByRole('button', { name: 'Confirmar exclusão' }));
    expect(await screen.findByText(/motivo/i, { selector: '.mensagem span' })).toBeTruthy();
    expect(m.rpcs.some((r) => r.nome === 'excluir_meta')).toBe(false);
    await user.type(motivo, 'Correção pedida pela coordenação');
    await user.click(screen.getByRole('button', { name: 'Confirmar exclusão' }));
    await waitFor(() => expect(m.rpcs.find((r) => r.nome === 'excluir_meta')?.params).toEqual({ p_id: 'nov-ana', p_motivo: 'Correção pedida pela coordenação' }));
  });

  it('coordenador: não vê nem escolhe a própria meta; mês encerrado fica bloqueado', async () => {
    const user = userEvent.setup();
    m.papel = 'coordenador';
    m.perfis = (m.perfis as { cras_id: string }[]).filter((p) => p.cras_id === 'c1');
    m.metas.push(meta('m-coord', 'coord', '2026-12-01', 'atendimentos', 100));
    const secao = await abrirMetas(user);
    await waitFor(() => expect(within(secao).getByRole('rowheader', { name: 'Ana' })).toBeTruthy());
    expect(within(secao).queryByRole('rowheader', { name: 'Carla Coord' })).toBeNull();
    await user.click(within(secao).getByRole('button', { name: 'Nova meta' }));
    const opcoes = within(screen.getByLabelText(/Funcionário \*/)).getAllByRole('option').map((o) => o.textContent);
    expect(opcoes).toEqual(['Selecione…', 'Ana', 'Bruno']);
    expect(m.rpcs.find((r) => r.nome === 'desempenho_diario')?.params).toMatchObject({ p_cras: 'c1' });
    expect(m.rpcs.find((r) => r.nome === 'alertas_gestao')?.params).toEqual({ p_cras: 'c1' });
    await user.click(within(secao).getByRole('button', { name: 'Mês anterior' }));
    expect(await within(secao).findByText('Mês encerrado.')).toBeTruthy();
    expect((within(secao).getByRole('button', { name: 'Nova meta' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('Relatório para impressão', () => {
  it('mostra cabeçalho com período dd/mm/aaaa, CRAS, emissão, rodapé e imprime', async () => {
    const user = userEvent.setup();
    const imprimir = vi.fn();
    window.print = imprimir;
    abrir('/gestao/relatorio?inicio=2026-12-01&fim=2026-12-04&cras=c1');
    expect(await screen.findByRole('heading', { name: 'Relatório de gestão — desempenho e metas' })).toBeTruthy();
    expect(screen.getByText('01/12/2026 a 04/12/2026')).toBeTruthy();
    expect(await screen.findByText('CRAS I')).toBeTruthy();
    expect(screen.getByText(/Desenvolvido por Código Genial/)).toBeTruthy();
    expect(m.rpcs.find((r) => r.nome === 'desempenho_metas')?.params).toMatchObject({ p_cras: 'c1' });
    await screen.findByText('Total de atendimentos');
    // Mapa de calor fica fora do PDF padrão.
    expect(screen.queryByText('Quando os atendimentos acontecem')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Imprimir / Salvar PDF' }));
    expect(imprimir).toHaveBeenCalled();
    expect(screen.getByRole('link', { name: 'Voltar para Gestão' }).getAttribute('href')).toBe('/gestao?inicio=2026-12-01&fim=2026-12-04&cras=c1');
  });
});
