import { useState } from 'react';
import Avatar from '../Avatar';
import { SeloStatus } from '../graficos/StatusMeta';
import { formatarDuracao } from '../../lib/duracao';
import { formatarDecimal, formatarPercentual, ordenarPor, type DesempenhoFuncionario, type Direcao } from '../../lib/gestao';

type Coluna = 'nome' | 'atendimentos' | 'diasDisponiveis' | 'meta' | 'pct' | 'projecao' | 'segundos' | 'tempoMedio' | 'atendPorHora' | 'diasComRegistro';

const COLUNAS: { chave: Coluna; titulo: string; num?: boolean }[] = [
  { chave: 'nome', titulo: 'Funcionário' },
  { chave: 'atendimentos', titulo: 'Atendimentos', num: true },
  { chave: 'diasDisponiveis', titulo: 'Dias disponíveis', num: true },
  { chave: 'meta', titulo: 'Meta ajustada', num: true },
  { chave: 'pct', titulo: '% atingido', num: true },
  { chave: 'projecao', titulo: 'Projeção do mês', num: true },
  { chave: 'segundos', titulo: 'Horas cronometradas', num: true },
  { chave: 'tempoMedio', titulo: 'Tempo médio', num: true },
  { chave: 'atendPorHora', titulo: 'Atend./hora cronometrada', num: true },
  { chave: 'diasComRegistro', titulo: 'Dias com registro', num: true },
];

/** Tabela de desempenho por funcionário, ordenável pelos cabeçalhos (aria-sort). */
export default function TabelaDesempenho({ linhas, mostrarCras = false }: { linhas: DesempenhoFuncionario[]; mostrarCras?: boolean }) {
  const [ordem, setOrdem] = useState<{ coluna: Coluna; direcao: Direcao }>({ coluna: 'atendimentos', direcao: 'desc' });
  const ordenadas = ordenarPor(linhas, (l) => l[ordem.coluna] ?? null, ordem.direcao);

  function ordenar(c: Coluna) {
    setOrdem((o) => (o.coluna === c ? { coluna: c, direcao: o.direcao === 'asc' ? 'desc' : 'asc' } : { coluna: c, direcao: c === 'nome' ? 'asc' : 'desc' }));
  }

  if (linhas.length === 0) return <p className="vazio">Nenhum funcionário no filtro.</p>;

  return (
    <div className="tabela-rolagem">
      <table className="tabela tabela-desempenho">
        <caption className="sr-only">Desempenho por funcionário. Clique no cabeçalho de uma coluna para ordenar.</caption>
        <thead>
          <tr>
            {COLUNAS.map((c) => (
              <th
                key={c.chave}
                scope="col"
                className={c.num ? 'num' : undefined}
                aria-sort={ordem.coluna === c.chave ? (ordem.direcao === 'asc' ? 'ascending' : 'descending') : undefined}
              >
                <button type="button" className="botao-ordenar" onClick={() => ordenar(c.chave)}>
                  {c.titulo}
                  <span className="seta-ordem" aria-hidden="true">
                    {ordem.coluna === c.chave ? (ordem.direcao === 'asc' ? '▲' : '▼') : '↕'}
                  </span>
                </button>
              </th>
            ))}
            <th scope="col">Status</th>
          </tr>
        </thead>
        <tbody>
          {ordenadas.map((l) => (
            <tr key={l.funcionario_id}>
              <th scope="row" className="celula-pessoa">
                <Avatar nome={l.nome} path={l.avatar_path} tamanho="p" decorativo />
                <span>
                  {l.nome}
                  {mostrarCras && l.cras_nome && <span className="texto-suave texto-pequeno bloco"> {l.cras_nome}</span>}
                </span>
              </th>
              <td className="num">{l.atendimentos.toLocaleString('pt-BR')}</td>
              <td className="num">
                {formatarDecimal(l.diasDisponiveis ?? null)}
                {l.ausencias && <span className="texto-suave texto-pequeno bloco">Ausências: {l.ausencias}</span>}
              </td>
              <td className="num">{formatarDecimal(l.meta)}</td>
              <td className="num">{formatarPercentual(l.pct)}</td>
              <td className="num">{l.projecao === null || l.projecao === undefined ? '—' : `${formatarDecimal(l.projecao)} de ${formatarDecimal(l.alvoMesAtual)}`}</td>
              <td className="num">{formatarDuracao(l.segundos)}</td>
              <td className="num">{l.tempoMedio === null ? '—' : formatarDuracao(l.tempoMedio)}</td>
              <td className="num">{formatarDecimal(l.atendPorHora, 2)}</td>
              <td className="num">{l.diasComRegistro}</td>
              <td><SeloStatus status={l.status} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
