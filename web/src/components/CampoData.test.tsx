// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import CampoData, { erroDataBR } from './CampoData';
import { hojeISO } from '../lib/datas';

afterEach(cleanup);

function Controlado({ inicial = '', max, onIso }: { inicial?: string; max?: string; onIso?: (v: string) => void }) {
  const [v, setV] = useState(inicial);
  return (
    <>
      <CampoData id="d" rotulo="Data" valor={v} max={max} onChange={(iso) => { setV(iso); onIso?.(iso); }} />
      <button type="button" onClick={() => setV('2026-01-05')}>externo</button>
      <output data-testid="iso">{v}</output>
    </>
  );
}

describe('CampoData', () => {
  it('mostra o ISO recebido em dd/mm/aaaa, com label, inputMode numérico e placeholder', () => {
    render(<Controlado inicial="2026-12-28" />);
    const campo = screen.getByLabelText('Data') as HTMLInputElement;
    expect(campo.value).toBe('28/12/2026');
    expect(campo.type).toBe('text');
    expect(campo.inputMode).toBe('numeric');
    expect(campo.placeholder).toBe('dd/mm/aaaa');
  });

  it('aplica a máscara ao digitar e só emite ISO quando a data está completa e é real', async () => {
    const user = userEvent.setup();
    const onIso = vi.fn();
    render(<Controlado onIso={onIso} />);
    const campo = screen.getByLabelText('Data') as HTMLInputElement;
    await user.type(campo, '0503');
    expect(campo.value).toBe('05/03');
    expect(screen.getByTestId('iso').textContent).toBe('');
    await user.type(campo, '2026');
    expect(campo.value).toBe('05/03/2026');
    expect(screen.getByTestId('iso').textContent).toBe('2026-03-05');
    expect(onIso).toHaveBeenLastCalledWith('2026-03-05');
  });

  it('data inexistente mostra erro e não emite ISO', async () => {
    const user = userEvent.setup();
    render(<Controlado />);
    const campo = screen.getByLabelText('Data');
    await user.type(campo, '31022026');
    expect(screen.getByTestId('iso').textContent).toBe('');
    expect(screen.getByText('Data inválida. Verifique dia, mês e ano.')).toBeTruthy();
    expect(campo.getAttribute('aria-invalid')).toBe('true');
    expect(campo.getAttribute('aria-describedby')).toContain('erro-d');
  });

  it('data futura com max = hoje mostra erro', async () => {
    const user = userEvent.setup();
    render(<Controlado max={hojeISO()} />);
    await user.type(screen.getByLabelText('Data'), '01012999');
    expect(screen.getByText('A data não pode ser futura.')).toBeTruthy();
  });

  it('incompleta: erro só ao sair do campo', async () => {
    const user = userEvent.setup();
    render(<Controlado />);
    await user.type(screen.getByLabelText('Data'), '12');
    expect(screen.queryByText(/incompleta/)).toBeNull();
    await user.tab();
    expect(screen.getByText('Data incompleta. Use o formato dd/mm/aaaa.')).toBeTruthy();
  });

  it('acompanha mudanças externas do valor', async () => {
    const user = userEvent.setup();
    render(<Controlado inicial="2026-12-28" />);
    await user.click(screen.getByRole('button', { name: 'externo' }));
    expect((screen.getByLabelText('Data') as HTMLInputElement).value).toBe('05/01/2026');
  });

  it('colar "28/12/2026" (e ISO) preenche e emite o ISO', async () => {
    const user = userEvent.setup();
    render(<Controlado />);
    const campo = screen.getByLabelText('Data') as HTMLInputElement;
    await user.click(campo);
    await user.paste('28/12/2026');
    expect(campo.value).toBe('28/12/2026');
    expect(screen.getByTestId('iso').textContent).toBe('2026-12-28');
    await user.clear(campo);
    await user.paste('2026-01-15');
    expect(campo.value).toBe('15/01/2026');
    expect(screen.getByTestId('iso').textContent).toBe('2026-01-15');
  });

  it('apagar com Backspace volta a vazio/incompleto e zera o ISO', async () => {
    const user = userEvent.setup();
    render(<Controlado inicial="2026-12-28" />);
    const campo = screen.getByLabelText('Data') as HTMLInputElement;
    await user.click(campo);
    await user.keyboard('{End}{Backspace}');
    expect(campo.value).toBe('28/12/202');
    expect(screen.getByTestId('iso').textContent).toBe('');
    await user.keyboard('{Backspace>9/}');
    expect(campo.value).toBe('');
    expect(screen.getByTestId('iso').textContent).toBe('');
  });

  it('corrigir só o dia no meio do texto não embaralha mês e ano (regressão)', async () => {
    const user = userEvent.setup();
    render(<Controlado inicial="2026-12-28" />);
    const campo = screen.getByLabelText('Data') as HTMLInputElement;
    await user.click(campo);
    // cursor logo depois do dia "28": apaga os 2 dígitos e digita 15
    campo.setSelectionRange(2, 2);
    await user.keyboard('{Backspace}{Backspace}');
    expect(campo.value).toBe('/12/2026');
    await user.keyboard('15');
    expect(campo.value).toBe('15/12/2026');
    expect(screen.getByTestId('iso').textContent).toBe('2026-12-15');
  });

  it('dia/mês com 1 dígito digitados com barra são completados ao sair do campo', async () => {
    const user = userEvent.setup();
    render(<Controlado />);
    const campo = screen.getByLabelText('Data') as HTMLInputElement;
    await user.type(campo, '5/3/2026');
    expect(campo.value).toBe('5/3/2026');
    await user.tab();
    expect(campo.value).toBe('05/03/2026');
    expect(screen.getByTestId('iso').textContent).toBe('2026-03-05');
    expect(screen.queryByText(/inválida|incompleta/)).toBeNull();
  });

  it('29/02 só em ano bissexto; max permite a própria data limite', async () => {
    const user = userEvent.setup();
    render(<Controlado max="2024-02-29" />);
    const campo = screen.getByLabelText('Data') as HTMLInputElement;
    await user.type(campo, '29022024');
    expect(screen.getByTestId('iso').textContent).toBe('2024-02-29');
    expect(screen.queryByText(/até|inválida/)).toBeNull();
    await user.clear(campo);
    await user.type(campo, '29022023');
    expect(screen.getByTestId('iso').textContent).toBe('');
    expect(screen.getByText('Data inválida. Verifique dia, mês e ano.')).toBeTruthy();
    await user.clear(campo);
    await user.type(campo, '01032024');
    expect(screen.getByText('A data deve ser até 29/02/2024.')).toBeTruthy();
  });

  it('erroDataBR (puro)', () => {
    expect(erroDataBR('')).toBeNull();
    expect(erroDataBR('10/10/2026')).toBeNull();
    expect(erroDataBR('10/10/2026', '2026-10-01')).toBe('A data deve ser até 01/10/2026.');
    expect(erroDataBR('10/10/2026', undefined, '2026-11-01')).toBe('A data deve ser a partir de 01/11/2026.');
  });
});
