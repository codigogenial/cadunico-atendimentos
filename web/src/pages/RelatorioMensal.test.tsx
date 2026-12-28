// @vitest-environment jsdom
(globalThis as unknown as { process: { env: Record<string, string> } }).process.env.TZ = 'America/Fortaleza';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const m = vi.hoisted(() => ({
  papel: 'admin' as 'admin' | 'coordenador',
  rpcs: [] as { nome: string; params: Record<string, unknown> }[],
  resumo: [] as unknown[],
  equipe: [] as unknown[],
  csv: [] as { nome: string; conteudo: string }[],
}));

vi.mock('../lib/auth', () => ({
  useAuth: () => ({
    perfil:
      m.papel === 'admin'
        ? { id: 'adm', nome: 'Admin Geral', papel: 'admin', cras_id: null, ativo: true }
        : { id: 'coord', nome: 'Carla Coord', papel: 'coordenador', cras_id: '11111111-1111-1111-1111-111111111111', ativo: true },
  }),
}));
vi.mock('../lib/dados', () => ({
  listarCras: async () => [
    { id: '11111111-1111-1111-1111-111111111111', nome: 'CRAS I', ativo: true },
    { id: '22222222-2222-2222-2222-222222222222', nome: 'CRAS II', ativo: true },
  ],
  listarTipos: async () => [],
}));
vi.mock('../lib/dadosGestao', () => ({
  buscarResumoMensal: async (mes: string, cras: string | null) => {
    m.rpcs.push({ nome: 'resumo_mensal', params: { mes, cras } });
    return m.resumo;
  },
  buscarResumoEquipe: async (mes: string, cras: string | null) => {
    m.rpcs.push({ nome: 'resumo_mensal_equipe', params: { mes, cras } });
    return m.equipe;
  },
  buscarDesempenhoMetas: async (f: Record<string, unknown>) => {
    m.rpcs.push({ nome: 'desempenho_metas', params: f });
    return [];
  },
  mensagemErroGestao: () => 'erro',
}));
vi.mock('../lib/csv', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/csv')>()),
  baixarCSV: (nome: string, conteudo: string) => m.csv.push({ nome, conteudo }),
}));

import RelatorioMensal from './RelatorioMensal';

const C1 = '11111111-1111-1111-1111-111111111111';
const C2 = '22222222-2222-2222-2222-222222222222';
const n = (mes: string, nivel: string, extra: Record<string, unknown>, atend: number, fam: number) => ({
  mes, nivel, cras_id: null, cras_nome: null, grupo: null, tipo_id: null, descricao: null, marcador: null,
  atendimentos: String(atend), familias: String(fam), sem_identificacao: '2', segundos: String(atend * 600), com_tempo: String(atend), ...extra,
});

function abrir(url: string) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/gestao/relatorio-mensal" element={<RelatorioMensal />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-28T12:00:00-03:00'));
  m.papel = 'admin';
  m.rpcs = [];
  m.csv = [];
  m.resumo = [
    n('2026-11-01', 'total', {}, 300, 250),
    n('2026-10-01', 'total', {}, 240, 200),
    n('2026-11-01', 'cras', { cras_id: C1, cras_nome: 'CRAS I' }, 180, 150),
    n('2026-11-01', 'cras', { cras_id: C2, cras_nome: 'CRAS II' }, 120, 100),
    n('2026-11-01', 'grupo', { grupo: 'INCLUSÃO' }, 100, 90),
    n('2026-11-01', 'tipo', { grupo: 'INCLUSÃO', tipo_id: 7, descricao: 'INCLUSÃO - BAIXA RENDA' }, 60, 55),
    n('2026-11-01', 'marcador', { marcador: 'BPC' }, 40, 38),
  ];
  m.equipe = [
    { cras_id: C1, cras_nome: 'CRAS I', servidores: 4, dias_disponiveis: 76, dias_ausencia: 5, ausencias_por_categoria: { ferias: 5 }, meta_ajustada: 700, realizado_meta: 180, atendimentos_por_servidor_dia: 2.37, correcoes_aprovadas: 3, correcoes_pendentes: 1 },
    { cras_id: C2, cras_nome: 'CRAS II', servidores: 3, dias_disponiveis: 60, dias_ausencia: 0, ausencias_por_categoria: {}, meta_ajustada: 0, realizado_meta: 0, atendimentos_por_servidor_dia: 2, correcoes_aprovadas: 0, correcoes_pendentes: 0 },
  ];
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('Relatório Mensal para a Secretaria (G-E4)', () => {
  it('municipal: cabeçalho, quadro-resumo, comparativo com "—" sem base, por CRAS e marcadores', async () => {
    abrir('/gestao/relatorio-mensal?mes=2026-11&cras=todos');
    expect(await screen.findByRole('heading', { name: /Relatório mensal de atendimentos do CadÚnico — novembro de 2026/ })).toBeTruthy();
    expect(screen.getByText(/Município de Carnaubal-CE/)).toBeTruthy();
    expect(screen.getByText('Todos os CRAS')).toBeTruthy();
    expect(screen.getByText(/por Admin Geral/)).toBeTruthy();
    expect(m.rpcs.find((r) => r.nome === 'resumo_mensal')?.params).toEqual({ mes: '2026-11-01', cras: null });
    expect(m.rpcs.some((r) => r.nome === 'desempenho_metas')).toBe(false);

    const quadro = (await screen.findByRole('heading', { name: 'Resumo do mês' })).closest('section') as HTMLElement;
    expect(within(quadro).getByText('300')).toBeTruthy();
    expect(within(quadro).getByText('250')).toBeTruthy();
    expect(within(quadro).getByText('00:10:00')).toBeTruthy();

    const comp = screen.getByRole('heading', { name: 'Comparativo' }).closest('section') as HTMLElement;
    const linhaAt = within(comp).getByRole('rowheader', { name: 'Atendimentos' }).closest('tr') as HTMLElement;
    // 300 × 240 → +25%; ano anterior sem dados → "—".
    expect(within(linhaAt).getByText('+25%')).toBeTruthy();
    expect(within(linhaAt).getAllByText('—').length).toBe(2);

    const porCras = screen.getByRole('heading', { name: 'Por CRAS' }).closest('section') as HTMLElement;
    expect(within(porCras).getByRole('rowheader', { name: 'CRAS I' })).toBeTruthy();
    expect(within(porCras).getByText('2,37')).toBeTruthy();
    expect(screen.getByRole('rowheader', { name: 'BPC' })).toBeTruthy();
    expect(screen.getByText('Dados sujeitos a correções posteriores aprovadas. Relatório com dados agregados; não contém nome, NIS ou endereço de famílias.')).toBeTruthy();
  });

  it('CSV com os mesmos números e nome relatorio_mensal_AAAA-MM_<CRAS>.csv', async () => {
    const user = userEvent.setup();
    abrir(`/gestao/relatorio-mensal?mes=2026-11&cras=${C1}`);
    await screen.findByRole('heading', { name: 'Resumo do mês' });
    await screen.findByText('CRAS I', { selector: 'dd' });
    await user.click(screen.getByRole('button', { name: 'Baixar CSV' }));
    expect(m.csv[0].nome).toBe('relatorio_mensal_2026-11_CRAS-I.csv');
    expect(m.csv[0].conteudo.startsWith('\uFEFF')).toBe(true);
    expect(m.csv[0].conteudo).toContain('Resumo;Total;Atendimentos;300;240;25%;;—');
  });

  it('observações da gestão são digitadas na hora e aparecem no relatório (sem gravar)', async () => {
    const user = userEvent.setup();
    abrir('/gestao/relatorio-mensal?mes=2026-11');
    await screen.findByRole('heading', { name: 'Resumo do mês' });
    await user.type(screen.getByLabelText(/Observações da gestão/), 'Mutirão em 15/11.');
    expect(screen.getByText('Mutirão em 15/11.', { selector: '.rm-observacoes' })).toBeTruthy();
  });

  it('coordenador fica preso ao próprio CRAS, mesmo com outro na URL; anexo usa desempenho_metas', async () => {
    m.papel = 'coordenador';
    abrir(`/gestao/relatorio-mensal?mes=2026-11&cras=${C2}&anexo=1`);
    await screen.findByRole('heading', { name: 'Resumo do mês' });
    expect(m.rpcs.find((r) => r.nome === 'resumo_mensal')?.params).toEqual({ mes: '2026-11-01', cras: C1 });
    expect(m.rpcs.find((r) => r.nome === 'desempenho_metas')?.params).toEqual({ inicio: '2026-11-01', fim: '2026-11-30', cras: C1, funcionario: null });
    expect(screen.queryByRole('heading', { name: 'Por CRAS' })).toBeNull();
    expect(await screen.findByRole('heading', { name: 'Anexo — desempenho por servidor' })).toBeTruthy();
  });
});
