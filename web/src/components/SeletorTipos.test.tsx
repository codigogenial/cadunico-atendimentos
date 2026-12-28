// @vitest-environment jsdom
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SeletorTipos from './SeletorTipos';
import type { TipoAtendimento } from '../lib/types';

const TIPOS: TipoAtendimento[] = [
  { id: 1, grupo: 'INCLUSÃO', descricao: 'INCLUSÃO - FAMÍLIA DE BAIXA RENDA', ordem: 10, ativo: true },
  { id: 2, grupo: 'INCLUSÃO', descricao: 'INCLUSÃO - TRANSFERÊNCIA', ordem: 20, ativo: true },
  { id: 3, grupo: 'VISITAS', descricao: 'VISITAS - VISITAS REALIZADAS', ordem: 530, ativo: true },
  { id: 4, grupo: 'LIGAÇÕES', descricao: 'LIGAÇÕES - DESBLOQUEIO DE SENHA DO CARTÃO', ordem: 420, ativo: true },
];

function Controlado({ inicial = [] as number[], onChange = (_: number[]) => {}, erro }: { inicial?: number[]; onChange?: (ids: number[]) => void; erro?: string }) {
  const [sel, setSel] = useState<number[]>(inicial);
  return (
    <SeletorTipos
      tipos={TIPOS}
      selecionados={sel}
      erro={erro}
      onChange={(ids) => {
        setSel(ids);
        onChange(ids);
      }}
    />
  );
}

afterEach(cleanup);

describe('SeletorTipos', () => {
  it('agrupa os tipos por grupo, com um grupo acessível por título', () => {
    render(<Controlado />);
    const inclusao = screen.getByRole('group', { name: 'INCLUSÃO' });
    expect(within(inclusao).getAllByRole('checkbox')).toHaveLength(2);
    expect(within(screen.getByRole('group', { name: 'VISITAS' })).getAllByRole('checkbox')).toHaveLength(1);
    expect(within(screen.getByRole('group', { name: 'LIGAÇÕES' })).getAllByRole('checkbox')).toHaveLength(1);
    expect(screen.getByText('Nenhum tipo selecionado.')).toBeTruthy();
  });

  it('o conjunto tem legenda e cada checkbox tem rótulo acessível', () => {
    render(<Controlado />);
    expect(screen.getByRole('group', { name: /Tipo\(s\) de atendimento/ })).toBeTruthy();
    for (const t of TIPOS) expect(screen.getByRole('checkbox', { name: t.descricao })).toBeTruthy();
    expect(screen.getByLabelText('Buscar tipo')).toBeTruthy();
  });

  it('busca ignora acentos e maiúsculas e filtra por descrição ou grupo', async () => {
    const user = userEvent.setup();
    render(<Controlado />);
    const busca = screen.getByLabelText('Buscar tipo');
    await user.type(busca, 'inclusao');
    expect(screen.getAllByRole('checkbox')).toHaveLength(2);
    expect(screen.queryByRole('group', { name: 'VISITAS' })).toBeNull();

    await user.clear(busca);
    await user.type(busca, 'ligacoes'); // casa pelo grupo "LIGAÇÕES"
    expect(screen.getAllByRole('checkbox')).toHaveLength(1);

    await user.clear(busca);
    await user.type(busca, 'cartão');
    expect(screen.getByRole('checkbox', { name: /DESBLOQUEIO/ })).toBeTruthy();
  });

  it('busca sem resultado mostra aviso', async () => {
    const user = userEvent.setup();
    render(<Controlado />);
    await user.type(screen.getByLabelText('Buscar tipo'), 'xyz');
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    expect(screen.getByText(/Nenhum tipo encontrado/)).toBeTruthy();
  });

  it('Enter na busca não envia o formulário', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn((e: Event) => e.preventDefault());
    render(
      <form onSubmit={(e) => onSubmit(e.nativeEvent)}>
        <Controlado />
      </form>,
    );
    await user.type(screen.getByLabelText('Buscar tipo'), 'visita{Enter}');
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('seleciona e desseleciona pelo checkbox, exibindo chips', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Controlado onChange={onChange} />);
    const cb1 = screen.getByRole('checkbox', { name: 'INCLUSÃO - FAMÍLIA DE BAIXA RENDA' }) as HTMLInputElement;
    const cb3 = screen.getByRole('checkbox', { name: 'VISITAS - VISITAS REALIZADAS' }) as HTMLInputElement;
    await user.click(cb1);
    await user.click(cb3);
    expect(onChange).toHaveBeenLastCalledWith([1, 3]);
    expect(cb1.checked).toBe(true);
    expect(screen.getByRole('button', { name: 'Remover INCLUSÃO - FAMÍLIA DE BAIXA RENDA' })).toBeTruthy();
    expect(screen.queryByText('Nenhum tipo selecionado.')).toBeNull();

    await user.click(cb1);
    expect(onChange).toHaveBeenLastCalledWith([3]);
    expect(cb1.checked).toBe(false);
    expect(screen.queryByRole('button', { name: /Remover INCLUSÃO/ })).toBeNull();
  });

  it('remove pelo botão × do chip', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Controlado inicial={[2, 4]} onChange={onChange} />);
    await user.click(screen.getByRole('button', { name: 'Remover INCLUSÃO - TRANSFERÊNCIA' }));
    expect(onChange).toHaveBeenLastCalledWith([4]);
    expect((screen.getByRole('checkbox', { name: 'INCLUSÃO - TRANSFERÊNCIA' }) as HTMLInputElement).checked).toBe(false);
  });

  it('seleção é preservada ao filtrar (itens ocultos continuam selecionados)', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Controlado onChange={onChange} />);
    await user.click(screen.getByRole('checkbox', { name: 'VISITAS - VISITAS REALIZADAS' }));
    await user.type(screen.getByLabelText('Buscar tipo'), 'inclus');
    await user.click(screen.getByRole('checkbox', { name: 'INCLUSÃO - TRANSFERÊNCIA' }));
    expect(onChange).toHaveBeenLastCalledWith([3, 2]);
    expect(screen.getByRole('button', { name: 'Remover VISITAS - VISITAS REALIZADAS' })).toBeTruthy();
  });

  it('chip de tipo desconhecido mostra o id', () => {
    render(<SeletorTipos tipos={TIPOS} selecionados={[99]} onChange={() => {}} />);
    expect(screen.getByText('Tipo 99')).toBeTruthy();
  });

  it('mostra erro associado ao fieldset via aria-describedby', () => {
    render(<Controlado erro="Selecione pelo menos um tipo de atendimento." />);
    const fs = screen.getByRole('group', { name: /Tipo\(s\) de atendimento/ });
    expect(fs.getAttribute('aria-describedby')).toBe('erro-tipos');
    expect(document.getElementById('erro-tipos')?.textContent).toBe('Selecione pelo menos um tipo de atendimento.');
  });
});
