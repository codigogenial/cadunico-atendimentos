// @vitest-environment jsdom
(globalThis as unknown as { process: { env: Record<string, string> } }).process.env.TZ = 'America/Fortaleza';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

type Filtro = [string, string, unknown];
const m = vi.hoisted(() => ({
  papel: 'funcionario' as 'admin' | 'coordenador' | 'funcionario',
  melhorias: [] as Record<string, unknown>[],
  eventos: [] as Record<string, unknown>[],
  rpcs: [] as { nome: string; params: Record<string, unknown> }[],
  erroRpc: {} as Record<string, { code: string; message: string }>,
  diretas: [] as string[],
}));

function construtor(tabela: string, executar: (filtros: Filtro[], unico: boolean) => { data: unknown; error: unknown }) {
  const filtros: Filtro[] = [];
  let unico = false;
  const b: Record<string, unknown> = {};
  const enc = (f: (...a: unknown[]) => void) => (...a: unknown[]) => {
    f(...a);
    return b;
  };
  b.select = enc(() => {});
  b.order = enc(() => {});
  b.limit = enc(() => {});
  b.maybeSingle = enc(() => (unico = true));
  for (const op of ['eq', 'in']) b[op] = enc((c, v) => filtros.push([op, c as string, v]));
  for (const op of ['insert', 'update', 'delete', 'upsert']) b[op] = enc(() => m.diretas.push(`${op}:${tabela}`));
  b.then = (ok: (v: unknown) => unknown, erro: (v: unknown) => unknown) => Promise.resolve().then(() => executar(filtros, unico)).then(ok, erro);
  return b;
}
const filtrar = (lista: Record<string, unknown>[], filtros: Filtro[]) =>
  lista.filter((l) => filtros.every(([op, c, v]) => (op === 'eq' ? l[c] === v : (v as unknown[]).includes(l[c]))));

vi.mock('../lib/supabase', () => ({
  supabase: {
    from: (tabela: string) =>
      construtor(tabela, (filtros, unico) => {
        const base = tabela === 'melhorias' ? m.melhorias : tabela === 'melhoria_eventos' ? m.eventos : [];
        const r = filtrar(base, filtros);
        return { data: unico ? r[0] ?? null : r, error: null };
      }),
    rpc: (nome: string, params: Record<string, unknown>) => {
      m.rpcs.push({ nome, params });
      const erro = m.erroRpc[nome];
      return construtor(nome, () => (erro ? { data: null, error: erro } : { data: nome === 'criar_melhoria' ? [{ id: 'novo', numero: 99 }] : nome === 'contador_melhorias' ? [{ nao_lidas: 0, recebidas: 0 }] : null, error: null }));
    },
  },
  mensagemErro: (e: { message?: string }) => e?.message ?? 'erro',
}));
vi.mock('../lib/auth', () => ({
  useAuth: () => ({
    perfil:
      m.papel === 'admin'
        ? { id: 'adm', nome: 'Admin', papel: 'admin', cras_id: null, ativo: true }
        : m.papel === 'coordenador'
          ? { id: 'coord', nome: 'Carla', papel: 'coordenador', cras_id: 'c1', ativo: true }
          : { id: 'ana', nome: 'Ana', papel: 'funcionario', cras_id: 'c1', ativo: true },
  }),
}));

import Melhorias from './Melhorias';
import NovaMelhoria from './NovaMelhoria';
import MelhoriaDetalhe, { AVISO_PLANEJAR, TEXTO_OCULTO } from './MelhoriaDetalhe';

const melhoria = (numero: number, extra: Record<string, unknown> = {}) => ({
  id: `id-${numero}`, numero, solicitante_id: 'ana', solicitante_nome: 'Ana', cras_id: 'c1', titulo: `Pedido ${numero}`, tipo: 'melhoria', area: 'gestao',
  descricao: 'Descrição longa o bastante', beneficio: 'Ganha tempo', alcance: 'todos', prioridade_sugerida: 'media', justificativa_urgencia: null,
  prazo_desejado: null, motivo_prazo: null, estado: 'recebida', prioridade_final: null, previsao: null, como_testar: null, versao_id: null,
  duplicada_de: null, ordem: 0, entregue_em: null, created_at: '2026-12-20T10:00:00Z', updated_at: '2026-12-20T10:00:00Z', ...extra,
});
const evento = (id: number, extra: Record<string, unknown>) => ({
  id, melhoria_id: 'id-5', autor_id: 'ana', autor_nome: 'Ana', tipo: 'comentario', estado_de: null, estado_para: null, texto: null,
  editado_em: null, oculto: false, oculto_motivo: null, oculto_em: null, created_at: '2026-12-20T10:00:00Z', ...extra,
});

function abrir(url: string) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/melhorias" element={<Melhorias />} />
        <Route path="/melhorias/nova" element={<NovaMelhoria />} />
        <Route path="/melhorias/:numero" element={<MelhoriaDetalhe />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-28T12:00:00-03:00'));
  m.papel = 'funcionario';
  m.rpcs = [];
  m.erroRpc = {};
  m.diretas = [];
  m.melhorias = [
    melhoria(5, { estado: 'em_analise' }),
    melhoria(6, { estado: 'planejada', previsao: 'v6 – fev/2027', prioridade_final: 'alta', solicitante_id: 'bruno', solicitante_nome: 'Bruno' }),
    melhoria(7, { estado: 'em_testes', solicitante_id: 'bruno' }),
    melhoria(8, { estado: 'entregue', entregue_em: '2026-12-10T10:00:00Z', versao_id: 1 }),
  ];
  m.eventos = [
    evento(1, { tipo: 'criacao', estado_para: 'recebida' }),
    evento(2, { tipo: 'comentario', autor_id: 'bruno', autor_nome: 'Bruno', oculto: true, oculto_motivo: 'NIS' }),
    evento(3, { tipo: 'comentario', texto: '<b>texto</b> **puro**', created_at: '2026-12-28T14:55:00Z' }),
  ];
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('Nova solicitação (M-E1)', () => {
  it('mostra o aviso fixo, valida e bloqueia CPF/NIS no texto', async () => {
    const user = userEvent.setup();
    abrir('/melhorias/nova');
    expect(screen.getByText('Não escreva nome, NIS, CPF ou endereço de famílias.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Enviar solicitação' }));
    expect(screen.getByText('O título deve ter de 5 a 120 caracteres.')).toBeTruthy();
    await user.type(screen.getByLabelText(/Título/), 'Filtro por bairro');
    await user.selectOptions(screen.getByLabelText(/^Tipo/), 'melhoria');
    await user.selectOptions(screen.getByLabelText(/Área do sistema/), 'gestao');
    await user.type(screen.getByLabelText(/O que acontece hoje/), 'Família NIS 12345678901 não aparece');
    await user.type(screen.getByLabelText(/Benefício esperado/), 'Agilidade');
    await user.selectOptions(screen.getByLabelText(/Quem será beneficiado/), 'meu_cras');
    await user.click(screen.getByRole('button', { name: 'Enviar solicitação' }));
    expect(screen.getByText(/parece conter CPF, NIS ou telefone/)).toBeTruthy();
    expect(m.rpcs.some((r) => r.nome === 'criar_melhoria')).toBe(false);
  });

  it('envia via criar_melhoria e abre o detalhe', async () => {
    const user = userEvent.setup();
    m.melhorias.push(melhoria(99, { id: 'novo', titulo: 'Filtro por bairro' }));
    abrir('/melhorias/nova');
    await user.type(screen.getByLabelText(/Título/), 'Filtro por bairro');
    await user.selectOptions(screen.getByLabelText(/^Tipo/), 'nova_funcao');
    await user.selectOptions(screen.getByLabelText(/Área do sistema/), 'meus_atendimentos');
    await user.type(screen.getByLabelText(/O que acontece hoje/), 'Hoje não há filtro por bairro na lista.');
    await user.type(screen.getByLabelText(/Benefício esperado/), 'Achar mais rápido');
    await user.selectOptions(screen.getByLabelText(/Quem será beneficiado/), 'todos');
    await user.click(screen.getByRole('button', { name: 'Enviar solicitação' }));
    expect(await screen.findByText(/Solicitação #99 enviada/)).toBeTruthy();
    expect(m.rpcs.find((r) => r.nome === 'criar_melhoria')?.params).toEqual({
      p_titulo: 'Filtro por bairro', p_tipo: 'nova_funcao', p_area: 'meus_atendimentos', p_descricao: 'Hoje não há filtro por bairro na lista.',
      p_beneficio: 'Achar mais rápido', p_alcance: 'todos', p_prioridade: 'media', p_justificativa_urgencia: null, p_prazo: null, p_motivo_prazo: null,
    });
    expect(m.diretas).toHaveLength(0);
  });
});

describe('Detalhe da solicitação (M-E2..M-E5)', () => {
  it('linha do tempo: comentário oculto, texto livre como texto puro, sem botão excluir; marca como lida', async () => {
    abrir('/melhorias/5');
    expect(await screen.findByText(TEXTO_OCULTO)).toBeTruthy();
    expect(screen.getByText('<b>texto</b> **puro**')).toBeTruthy();
    expect(document.querySelector('.texto-livre b')).toBeNull();
    expect(screen.queryByRole('button', { name: /excluir|apagar/i })).toBeNull();
    expect(m.rpcs.find((r) => r.nome === 'marcar_melhoria_lida')?.params).toEqual({ p_id: 'id-5' });
    // Comentário próprio com menos de 15 min pode ser corrigido.
    expect(screen.getByRole('button', { name: 'Corrigir (até 15 min)' })).toBeTruthy();
  });

  it('limite de 50 comentários por dia aparece em português', async () => {
    const user = userEvent.setup();
    m.erroRpc.comentar_melhoria = { code: 'P0001', message: 'Limite de 50 comentários por dia atingido.' };
    abrir('/melhorias/5');
    await user.type(await screen.findByLabelText('Comentário'), 'Mais um detalhe');
    await user.click(screen.getByRole('button', { name: 'Enviar comentário' }));
    expect(await screen.findByText('Limite de 50 comentários por dia atingido.')).toBeTruthy();
  });

  it('solicitante reabre entrega em até 30 dias com explicação', async () => {
    const user = userEvent.setup();
    abrir('/melhorias/8');
    await user.click(await screen.findByLabelText(/A entrega não atendeu/));
    await user.type(screen.getByLabelText('Explique o que não atendeu'), 'O filtro não salva.');
    await user.click(screen.getByRole('button', { name: 'Reabrir solicitação' }));
    expect(await screen.findByText('Solicitação reaberta para análise.')).toBeTruthy();
    expect(m.rpcs.find((r) => r.nome === 'mudar_estado_melhoria')?.params).toMatchObject({ p_id: 'id-8', p_estado: 'em_analise', p_comentario: 'O filtro não salva.' });
  });

  it('admin: planejar exige previsão, prioridade e confirmação do aviso de visibilidade', async () => {
    const user = userEvent.setup();
    m.papel = 'admin';
    abrir('/melhorias/5');
    await user.selectOptions(await screen.findByLabelText('Novo estado'), 'planejada');
    expect(screen.getByText(AVISO_PLANEJAR)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Aplicar' }));
    expect(screen.getByText('Informe a versão ou o mês previsto.')).toBeTruthy();
    const form = screen.getByRole('form', { name: 'Mudar estado' });
    await user.type(within(form).getByLabelText('Versão ou mês previsto'), 'v6 – fev/2027');
    await user.selectOptions(within(form).getByLabelText('Prioridade final'), 'alta');
    await user.click(screen.getByRole('button', { name: 'Aplicar' }));
    expect(screen.getByText(/Confirme que revisou o texto e os comentários/)).toBeTruthy();
    expect(m.rpcs.some((r) => r.nome === 'mudar_estado_melhoria')).toBe(false);
    await user.click(screen.getByLabelText(/Revisei o texto e os comentários/));
    await user.click(screen.getByRole('button', { name: 'Aplicar' }));
    expect(await screen.findByText('Estado alterado para "Planejada".')).toBeTruthy();
    expect(m.rpcs.find((r) => r.nome === 'mudar_estado_melhoria')?.params).toEqual({
      p_id: 'id-5', p_estado: 'planejada', p_comentario: null, p_previsao: 'v6 – fev/2027', p_prioridade_final: 'alta', p_duplicada_de: null, p_como_testar: null,
    });
  });

  it('admin: redigir envia null para campos não alterados e motivo obrigatório', async () => {
    const user = userEvent.setup();
    m.papel = 'admin';
    m.melhorias[0] = melhoria(5, { estado: 'em_analise', justificativa_urgencia: 'Urgente por causa do NIS 12345678901', prioridade_sugerida: 'urgente' });
    abrir('/melhorias/5');
    await user.click(await screen.findByRole('button', { name: 'Editar texto (remover dado pessoal)' }));
    const just = screen.getByLabelText(/Justificativa da urgência/);
    await user.clear(just);
    await user.click(screen.getByRole('button', { name: 'Salvar texto' }));
    expect(screen.getByText('Informe o motivo (5 a 300 caracteres).')).toBeTruthy();
    await user.type(screen.getByLabelText(/Motivo da edição/), 'Removido NIS');
    await user.click(screen.getByRole('button', { name: 'Salvar texto' }));
    expect(await screen.findByText('Texto da solicitação atualizado.')).toBeTruthy();
    expect(m.rpcs.find((r) => r.nome === 'redigir_melhoria')?.params).toMatchObject({
      p_id: 'id-5', p_motivo: 'Removido NIS', p_justificativa_urgencia: '', p_motivo_prazo: null,
    });
  });

  it('admin oculta comentário com motivo', async () => {
    const user = userEvent.setup();
    m.papel = 'admin';
    abrir('/melhorias/5');
    await user.click(await screen.findByRole('button', { name: 'Ocultar (dado pessoal)' }));
    await user.type(screen.getByLabelText(/Motivo para ocultar/), 'Tinha CPF');
    await user.click(screen.getByRole('button', { name: 'Confirmar ocultação' }));
    expect(m.rpcs.find((r) => r.nome === 'ocultar_comentario_melhoria')?.params).toEqual({ p_evento: 3, p_motivo: 'Tinha CPF' });
  });
});

describe('Lista e roteiro', () => {
  it('roteiro agrupa por estado e próximas por previsão; admin vê Triagem e exportação', async () => {
    const user = userEvent.setup();
    m.papel = 'admin';
    abrir('/melhorias?aba=roteiro');
    const proximas = (await screen.findByRole('heading', { name: 'Próximas' })).closest('section') as HTMLElement;
    expect(within(proximas).getByRole('heading', { name: 'v6 – fev/2027' })).toBeTruthy();
    expect(within(proximas).getByText('Pedido 6')).toBeTruthy();
    const testes = screen.getByRole('heading', { name: /Em testes/ }).closest('section') as HTMLElement;
    expect(within(testes).getByText('Pedido 7')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Exportar roteiro (Markdown)' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Triagem' })).toBeTruthy();
    await user.click(screen.getByRole('tab', { name: 'Minhas solicitações' }));
    expect(screen.queryByRole('tab', { name: 'Do meu CRAS' })).toBeNull();
  });

  it('funcionário: sem aba de triagem nem exportação', async () => {
    abrir('/melhorias');
    expect(await screen.findByText('Pedido 5')).toBeTruthy();
    expect(screen.queryByRole('tab', { name: 'Triagem' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Exportar/ })).toBeNull();
  });
});
