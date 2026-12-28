// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

// Supabase falso: builder encadeável que registra as operações (sem rede).
type Filtro = [string, string, unknown];
interface Estado { tabela: string; op: string; dados: unknown; filtros: Filtro[]; range: [number, number] | null }
const m = vi.hoisted(() => ({
  papel: 'admin' as 'admin' | 'coordenador',
  metas: [] as Record<string, unknown>[],
  diario: [] as unknown[],
  horario: [] as unknown[],
  porTipo: [] as unknown[],
  perfis: [] as unknown[],
  escritas: [] as Estado[],
  erroInsert: null as null | { code: string; message: string },
  rpcs: [] as { nome: string; params: unknown }[],
  csv: [] as { nome: string; conteudo: string }[],
  seq: 0,
}));

function construtor(tabela: string, executar: (e: Estado) => { data: unknown; error: unknown }) {
  const e: Estado = { tabela, op: 'select', dados: null, filtros: [], range: null };
  const b: Record<string, unknown> = {};
  const enc = (f: (...a: unknown[]) => void) => (...a: unknown[]) => {
    f(...a);
    return b;
  };
  b.select = enc(() => {});
  b.order = enc(() => {});
  b.limit = enc(() => {});
  for (const op of ['eq', 'in', 'gte', 'lte']) b[op] = enc((c, v) => e.filtros.push([op, c as string, v]));
  b.range = enc((de, ate) => (e.range = [de as number, ate as number]));
  b.insert = enc((d) => ((e.op = 'insert'), (e.dados = d)));
  b.update = enc((d) => ((e.op = 'update'), (e.dados = d)));
  b.delete = enc(() => (e.op = 'delete'));
  b.then = (ok: (v: unknown) => unknown, erro: (v: unknown) => unknown) => Promise.resolve().then(() => executar(e)).then(ok, erro);
  return b;
}

function filtrar(lista: Record<string, unknown>[], filtros: Filtro[]) {
  return lista.filter((l) => filtros.every(([op, c, v]) => (op === 'eq' ? l[c] === v : op === 'in' ? (v as unknown[]).includes(l[c]) : true)));
}

function executarMetas(e: Estado) {
  if (e.op === 'select') return { data: filtrar(m.metas, e.filtros), error: null };
  m.escritas.push(e);
  if (e.op === 'insert') {
    if (m.erroInsert) return { data: null, error: m.erroInsert };
    const lista = (Array.isArray(e.dados) ? e.dados : [e.dados]) as Record<string, unknown>[];
    for (const d of lista) m.metas.push({ ...d, id: `n${++m.seq}` });
    return { data: null, error: null };
  }
  const alvo = filtrar(m.metas, e.filtros);
  if (e.op === 'update') alvo.forEach((x) => Object.assign(x, e.dados));
  if (e.op === 'delete') m.metas = m.metas.filter((x) => !alvo.includes(x));
  return { data: alvo.map((x) => ({ id: x.id })), error: null };
}

vi.mock('../lib/supabase', () => ({
  supabase: {
    from: (tabela: string) =>
      construtor(tabela, (e) => {
        if (tabela === 'metas') return executarMetas(e);
        if (tabela === 'perfis') return { data: m.perfis, error: null };
        if (tabela === 'cras') return { data: [{ id: 'c1', nome: 'CRAS I', ativo: true, created_at: '' }, { id: 'c2', nome: 'CRAS II', ativo: true, created_at: '' }], error: null };
        if (tabela === 'tipos_atendimento') return { data: [{ id: 3, grupo: 'G', descricao: 'INCLUSÃO', ordem: 0, ativo: true }], error: null };
        return { data: [], error: null };
      }),
    rpc: (nome: string, params: unknown) => {
      m.rpcs.push({ nome, params });
      return construtor(nome, (e) => {
        const dados = nome === 'desempenho_diario' ? m.diario : nome === 'desempenho_horario' ? m.horario : m.porTipo;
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

beforeEach(() => {
  m.papel = 'admin';
  m.seq = 0;
  m.escritas = [];
  m.rpcs = [];
  m.csv = [];
  m.erroInsert = null;
  m.perfis = [perfil('ana', 'Ana'), perfil('bruno', 'Bruno'), perfil('coord', 'Carla Coord', 'coordenador'), perfil('zeca', 'Zeca', 'funcionario', 'c2')];
  // Dezembro/2026: 23 dias úteis. Meta de Ana 230 → 01–04/12 (4 dias úteis) = 40.
  m.metas = [{ id: 'm-ana', funcionario_id: 'ana', mes: '2026-12-01', indicador: 'atendimentos', tipo_id: null, alvo: 230, observacao: null }];
  m.diario = [linha('2026-12-01', 'ana', 'Ana', 20, 3600), linha('2026-12-02', 'ana', 'Ana', 22, 3600), linha('2026-12-02', 'bruno', 'Bruno', 5, 0)];
  m.horario = [{ dia_semana: 2, hora: 9, atendimentos: 30 }];
  m.porTipo = [{ tipo_id: 3, grupo: 'G', descricao: 'INCLUSÃO', cras_id: 'c1', cras_nome: 'CRAS I', funcionario_id: 'ana', funcionario_nome: 'Ana', total: '42', tempo_total_segundos: '7200' }];
});
afterEach(cleanup);

describe('Gestão — desempenho', () => {
  it('chama os RPCs com o período da URL e mostra indicadores, gráficos e tabela', async () => {
    abrir();
    expect(await screen.findByText('Total de atendimentos')).toBeTruthy();
    const diario = m.rpcs.find((r) => r.nome === 'desempenho_diario');
    expect(diario?.params).toEqual({ p_inicio: '2026-12-01', p_fim: '2026-12-04', p_cras: null, p_funcionario: null });
    expect(m.rpcs.some((r) => r.nome === 'desempenho_horario')).toBe(true);
    expect(m.rpcs.some((r) => r.nome === 'relatorio_atendimentos')).toBe(true);
    // 42 de 40 → 105%: meta atingida (só Ana tem meta).
    const tile = screen.getByText('Meta atingida (geral)').parentElement as HTMLElement;
    expect(within(tile).getByText('105%')).toBeTruthy();
    expect(within(tile).getByText('Meta atingida')).toBeTruthy();
    expect(screen.getByText('Atendimentos por hora cronometrada')).toBeTruthy();
    expect(screen.getByRole('img', { name: /Evolução diária: 47 atendimentos em 4 dias/ })).toBeTruthy();
    // Tabela de desempenho: Ana, Bruno e Carla (ativos do escopo); Zeca é do CRAS II mas admin vê todos.
    const tabela = screen.getByRole('table', { name: /Desempenho por funcionário/ });
    const ana = within(tabela).getByRole('rowheader', { name: /^Ana/ }).closest('tr') as HTMLElement;
    expect(within(ana).getByText('42')).toBeTruthy();
    expect(within(ana).getByText('105%')).toBeTruthy();
    const bruno = within(tabela).getByRole('rowheader', { name: /^Bruno/ }).closest('tr') as HTMLElement;
    expect(within(bruno).getByText('Sem meta')).toBeTruthy();
    expect(screen.getByText(/Feriados e ausências ainda não são descontados das metas/)).toBeTruthy();
  });

  it('tabela ordenável pelo cabeçalho (aria-sort)', async () => {
    const user = userEvent.setup();
    abrir();
    const tabela = await screen.findByRole('table', { name: /Desempenho por funcionário/ });
    await user.click(within(tabela).getByRole('button', { name: /Funcionário/ }));
    expect(within(tabela).getByRole('columnheader', { name: /Funcionário/ }).getAttribute('aria-sort')).toBe('ascending');
    const nomes = within(tabela).getAllByRole('rowheader').map((c) => c.querySelector(':scope > span:last-child')?.firstChild?.textContent);
    expect(nomes.slice(0, 3)).toEqual(['Ana', 'Bruno', 'Carla Coord']);
  });

  it('exporta CSV de desempenho, série diária e por tipo (separador ;, BOM)', async () => {
    const user = userEvent.setup();
    abrir();
    await user.click(await screen.findByRole('button', { name: 'Desempenho (CSV)' }));
    await user.click(screen.getByRole('button', { name: 'Série diária (CSV)' }));
    await user.click(screen.getByRole('button', { name: 'Por tipo (CSV)' }));
    const [desempenho, diario, tipo] = m.csv;
    expect(desempenho.nome).toBe('desempenho_2026-12-01_a_2026-12-04.csv');
    expect(desempenho.conteudo.startsWith('\uFEFF')).toBe(true);
    const linhas = desempenho.conteudo.replace('\uFEFF', '').split('\r\n');
    expect(linhas[0]).toContain('Funcionário;CRAS;Atendimentos;Meta do período (proporcional);% atingido;Status');
    expect(linhas[1]).toMatch(/^Ana;CRAS I;42;40;105;Meta atingida;/);
    expect(diario.conteudo).toContain('01/12/2026;terça-feira;20;01:00:00;10');
    expect(tipo.conteudo).toContain('INCLUSÃO;42');
  });

  it('link do relatório leva os mesmos filtros', async () => {
    abrir();
    const link = await screen.findByRole('link', { name: 'Relatório para impressão / PDF' });
    expect(link.getAttribute('href')).toBe('/gestao/relatorio?inicio=2026-12-01&fim=2026-12-04');
  });

  it('período acima de 366 dias não consulta o banco', async () => {
    abrir('/gestao?inicio=2025-01-01&fim=2026-12-04');
    expect(await screen.findByText('O período máximo é de 366 dias.')).toBeTruthy();
    expect(m.rpcs).toHaveLength(0);
  });
});

describe('Gestão — metas', () => {
  it('cria meta (insert direto em metas, mês = dia 1)', async () => {
    const user = userEvent.setup();
    abrir();
    await screen.findByRole('heading', { name: 'Metas individuais' });
    await user.click(screen.getByRole('button', { name: 'Nova meta' }));
    await user.selectOptions(screen.getByLabelText(/Funcionário \*/), 'bruno');
    await user.type(screen.getByLabelText(/Alvo mensal/), '115');
    expect(screen.getByText('Meta diária: 5')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Salvar meta' }));
    expect(await screen.findByText('Meta criada.')).toBeTruthy();
    const ins = m.escritas.find((e) => e.op === 'insert');
    expect(ins?.dados).toEqual({ funcionario_id: 'bruno', mes: '2026-12-01', indicador: 'atendimentos', tipo_id: null, alvo: 115, observacao: null });
  });

  it('meta duplicada é barrada antes de ir ao banco; erro do banco aparece em português', async () => {
    const user = userEvent.setup();
    abrir();
    await screen.findByRole('heading', { name: 'Metas individuais' });
    await user.click(screen.getByRole('button', { name: 'Nova meta' }));
    await user.selectOptions(screen.getByLabelText(/Funcionário \*/), 'ana');
    await user.type(screen.getByLabelText(/Alvo mensal/), '10');
    await user.click(screen.getByRole('button', { name: 'Salvar meta' }));
    expect(await screen.findByText(/Já existe uma meta deste indicador/)).toBeTruthy();
    expect(m.escritas).toHaveLength(0);

    m.erroInsert = { code: '42501', message: 'Só é possível definir metas para funcionários do seu CRAS.' };
    await user.selectOptions(screen.getByLabelText(/Funcionário \*/), 'bruno');
    await user.click(screen.getByRole('button', { name: 'Salvar meta' }));
    expect(await screen.findByText('Só é possível definir metas para funcionários do seu CRAS.')).toBeTruthy();
  });

  it('copia do mês anterior só as metas que ainda não existem', async () => {
    const user = userEvent.setup();
    m.metas.push(
      { id: 'nov-ana', funcionario_id: 'ana', mes: '2026-11-01', indicador: 'atendimentos', tipo_id: null, alvo: 200, observacao: null },
      { id: 'nov-bruno', funcionario_id: 'bruno', mes: '2026-11-01', indicador: 'horas', tipo_id: null, alvo: 80, observacao: 'meio período' },
    );
    abrir();
    await screen.findByRole('heading', { name: 'Metas individuais' });
    await user.click(screen.getByRole('button', { name: 'Copiar metas do mês anterior' }));
    expect(await screen.findByText(/1 meta\(s\) copiada\(s\) de novembro de 2026/)).toBeTruthy();
    const ins = m.escritas.find((e) => e.op === 'insert');
    expect(ins?.dados).toEqual([{ funcionario_id: 'bruno', mes: '2026-12-01', indicador: 'horas', tipo_id: null, alvo: 80, observacao: 'meio período' }]);
  });

  it('aplica a todos do CRAS: cria para quem não tem e mantém as existentes', async () => {
    const user = userEvent.setup();
    abrir();
    await screen.findByRole('heading', { name: 'Metas individuais' });
    await user.click(screen.getByRole('button', { name: 'Aplicar a todos do CRAS' }));
    const form = screen.getByRole('form', { name: /Aplicar a todos do CRAS/ });
    await user.selectOptions(within(form).getByLabelText(/CRAS/), 'c1');
    await user.type(within(form).getByLabelText(/Alvo mensal/), '200');
    await user.click(within(form).getByRole('button', { name: 'Aplicar meta' }));
    expect(await screen.findByText(/Meta aplicada: 2 criada\(s\), 1 mantida\(s\)/)).toBeTruthy();
    const ins = m.escritas.find((e) => e.op === 'insert');
    expect((ins?.dados as { funcionario_id: string }[]).map((d) => d.funcionario_id).sort()).toEqual(['bruno', 'coord']);
    expect(m.escritas.some((e) => e.op === 'update')).toBe(false);
  });

  it('exclui com confirmação (delete + select para conferir)', async () => {
    const user = userEvent.setup();
    abrir();
    await user.click(await screen.findByRole('button', { name: 'Excluir meta de Ana (Atendimentos)' }));
    await user.click(screen.getByRole('button', { name: 'Confirmar exclusão' }));
    expect(await screen.findByText('Meta excluída.')).toBeTruthy();
    expect(m.escritas.find((e) => e.op === 'delete')?.filtros).toEqual([['eq', 'id', 'm-ana']]);
  });

  it('coordenador: não vê nem pode escolher a própria meta', async () => {
    const user = userEvent.setup();
    m.papel = 'coordenador';
    m.perfis = (m.perfis as { cras_id: string }[]).filter((p) => p.cras_id === 'c1');
    m.metas.push({ id: 'm-coord', funcionario_id: 'coord', mes: '2026-12-01', indicador: 'atendimentos', tipo_id: null, alvo: 100, observacao: null });
    abrir();
    const secao = (await screen.findByRole('heading', { name: 'Metas individuais' })).closest('section') as HTMLElement;
    await waitFor(() => expect(within(secao).getByRole('rowheader', { name: 'Ana' })).toBeTruthy());
    expect(within(secao).queryByRole('rowheader', { name: 'Carla Coord' })).toBeNull();
    await user.click(within(secao).getByRole('button', { name: 'Nova meta' }));
    const opcoes = within(screen.getByLabelText(/Funcionário \*/)).getAllByRole('option').map((o) => o.textContent);
    expect(opcoes).toEqual(['Selecione…', 'Ana', 'Bruno']);
    // RPC recebe o CRAS do coordenador.
    expect(m.rpcs.find((r) => r.nome === 'desempenho_diario')?.params).toMatchObject({ p_cras: 'c1' });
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
    expect(screen.getByText('Emitido em')).toBeTruthy();
    expect(screen.getByText(/Desenvolvido por Código Genial/)).toBeTruthy();
    expect(m.rpcs.find((r) => r.nome === 'desempenho_diario')?.params).toMatchObject({ p_cras: 'c1' });
    await screen.findByText('Total de atendimentos');
    await user.click(screen.getByRole('button', { name: 'Imprimir / Salvar PDF' }));
    expect(imprimir).toHaveBeenCalled();
    expect(screen.getByRole('link', { name: 'Voltar para Gestão' }).getAttribute('href')).toBe('/gestao?inicio=2026-12-01&fim=2026-12-04&cras=c1');
  });
});
