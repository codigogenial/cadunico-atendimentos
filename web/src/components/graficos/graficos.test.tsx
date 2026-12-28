// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CartaoGrafico } from './base';
import GraficoLinha from './GraficoLinha';
import GraficoBarrasH from './GraficoBarrasH';
import MapaCalor from './MapaCalor';
import { CartaoIndicador, ListaPercentual, SeloStatus } from './StatusMeta';
import { matrizHoraria } from '../../lib/gestao';

afterEach(cleanup);

const pontos = [
  { rotulo: '01/12', titulo: 'terça-feira, 01/12/2026', valor: 4, referencia: 10 },
  { rotulo: '02/12', titulo: 'quarta-feira, 02/12/2026', valor: 12, referencia: 10 },
  { rotulo: '05/12', titulo: 'sábado, 05/12/2026', valor: 0, referencia: null },
];

describe('GraficoLinha', () => {
  it('é role="img" com rótulo, desenha linha 2px e referência tracejada com nome e número', () => {
    const { container } = render(<GraficoLinha pontos={pontos} nomeSerie="Atendimentos" nomeReferencia="Meta diária" descricao="Evolução diária" />);
    expect(screen.getByRole('img', { name: 'Evolução diária' })).toBeTruthy();
    expect(container.querySelector('path.g-linha')).toBeTruthy();
    expect(container.querySelectorAll('path.g-referencia').length).toBe(1);
    expect(screen.getByText('Meta diária: 10')).toBeTruthy();
  });

  it('teclado (setas) mostra a dica com o valor e a meta do dia', () => {
    render(<GraficoLinha pontos={pontos} nomeSerie="Atendimentos" nomeReferencia="Meta diária" descricao="Evolução diária" />);
    const svg = screen.getByRole('img', { name: 'Evolução diária' });
    fireEvent.keyDown(svg, { key: 'ArrowRight' });
    expect(screen.getByText('terça-feira, 01/12/2026')).toBeTruthy();
    fireEvent.keyDown(svg, { key: 'ArrowRight' });
    const dica = screen.getByText('quarta-feira, 02/12/2026').parentElement as HTMLElement;
    expect(within(dica).getByText('12')).toBeTruthy();
    expect(within(dica).getByText('Meta diária')).toBeTruthy();
    fireEvent.blur(svg);
    expect(screen.queryByText('quarta-feira, 02/12/2026')).toBeNull();
  });
});

describe('GraficoBarrasH', () => {
  const itens = [
    { chave: 'a', rotulo: 'Ana', valor: 30, meta: 40 },
    { chave: 'b', rotulo: 'Bruno', valor: 10, meta: null },
  ];
  it('cada barra é focável, com rótulo acessível, valor na ponta e marcador de meta', () => {
    const { container } = render(<GraficoBarrasH itens={itens} nomeValor="Atendimentos" nomeMeta="Meta do período" descricao="Por funcionário" />);
    expect(screen.getByRole('group', { name: 'Por funcionário' })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Ana: 30 atendimentos, meta do período 40' })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Bruno: 10 atendimentos, meta do período não definida' })).toBeTruthy();
    expect(container.querySelectorAll('line.g-marca-meta').length).toBe(1);
    expect(container.querySelector('text.g-valor')?.textContent).toBe('30');
  });
  it('hover mostra a dica com valor e meta', () => {
    render(<GraficoBarrasH itens={itens} nomeValor="Atendimentos" nomeMeta="Meta do período" descricao="Por funcionário" />);
    fireEvent.pointerEnter(screen.getByRole('img', { name: /^Ana/ }));
    const dica = document.querySelector('.grafico-dica') as HTMLElement;
    expect(dica.textContent).toContain('Ana');
    expect(dica.textContent).toContain('40');
    expect(dica.getAttribute('aria-hidden')).toBe('true');
  });
  it('"Outros" usa a cor de menor ênfase', () => {
    const { container } = render(<GraficoBarrasH itens={[{ chave: 'o', rotulo: 'Outros (3 tipos)', valor: 5, outros: true }]} nomeValor="Atendimentos" descricao="Tipos" />);
    expect(container.querySelector('path.g-barra-outros')).toBeTruthy();
  });
});

describe('MapaCalor', () => {
  it('classes sequenciais, escala e dica pelo teclado', () => {
    const m = matrizHoraria([{ dia_semana: 1, hora: 7, atendimentos: 10 }, { dia_semana: 2, hora: 8, atendimentos: 1 }]);
    const { container } = render(<MapaCalor matriz={m} descricao="Dia × hora." />);
    expect(container.querySelectorAll('rect.calor-5').length).toBe(1);
    expect(container.querySelectorAll('rect.calor-1').length).toBe(1);
    const svg = screen.getByRole('img', { name: /Dia × hora/ });
    fireEvent.keyDown(svg, { key: 'ArrowRight' });
    expect(screen.getByText('segunda-feira, 07h–08h')).toBeTruthy();
    expect(document.querySelector('.grafico-dica')?.textContent).toContain('10');
  });
});

describe('Status e cartões', () => {
  it('status sempre com texto (não só cor)', () => {
    render(
      <>
        <SeloStatus status="atingida" />
        <SeloStatus status="em_risco" />
        <SeloStatus status="atencao" />
        <SeloStatus status="abaixo" />
        <SeloStatus status="sem_meta" />
      </>,
    );
    for (const t of ['Meta atingida', 'Em risco', 'Atenção', 'Abaixo da meta', 'Sem meta']) expect(screen.getByText(t)).toBeTruthy();
  });
  it('lista de % da meta com medidores focáveis', () => {
    render(<ListaPercentual descricao="% da meta" itens={[{ chave: 'a', rotulo: 'Ana', pct: 120, status: 'atingida', detalhe: '48 de 40' }]} />);
    expect(screen.getByRole('img', { name: 'Ana: 120% da meta (48 de 40), Meta atingida' })).toBeTruthy();
  });
  it('cartão de indicador', () => {
    render(<CartaoIndicador rotulo="Total de atendimentos" valor="1.234" detalhe="3 funcionários" />);
    expect(screen.getByText('1.234')).toBeTruthy();
  });
  it('CartaoGrafico alterna para a tabela equivalente (sempre presente para leitores de tela)', async () => {
    const user = userEvent.setup();
    render(
      <CartaoGrafico titulo="Meu gráfico" tabela={<table><tbody><tr><td>linha da tabela</td></tr></tbody></table>}>
        <svg role="img" aria-label="desenho" />
      </CartaoGrafico>,
    );
    expect(screen.getByRole('figure', { name: 'Meu gráfico' })).toBeTruthy();
    expect(screen.getByText('linha da tabela')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Ver tabela' }));
    expect(screen.getByRole('button', { name: 'Ver gráfico' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('linha da tabela').closest('.grafico-tabela')?.classList.contains('sr-only-tela')).toBe(false);
  });
});
