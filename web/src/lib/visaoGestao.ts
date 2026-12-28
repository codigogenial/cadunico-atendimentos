import {
  aplicarMetasServidor,
  desempenhoPorFuncionario,
  disponibilidadePorServidor,
  indicadoresV5,
  inicioDoMes,
  matrizHoraria,
  pessoasDasMetas,
  serieDiariaV5,
  topTipos,
  type LinhaDiaria,
  type LinhaHoraria,
  type PessoaGestao,
} from './gestao';
import type { LinhaDesempenhoMeta, LinhaDiaDisponivel, LinhaRelatorio, Perfil, TipoAtendimento } from './types';
import type { VisaoDesempenho } from '../components/gestao/PainelDesempenho';

export interface EntradaVisao {
  diario: LinhaDiaria[];
  horario: LinhaHoraria[];
  porTipo: LinhaRelatorio[];
  /** v5: public.desempenho_metas (fonte única das metas ajustadas). */
  metasServidor: LinhaDesempenhoMeta[];
  /** v5: public.dias_disponiveis (marcas de feriado/ausência e dias disponíveis). */
  dias: LinhaDiaDisponivel[];
  /** v5: atendimentos com tempo registrado no filtro (null = não carregado). */
  comTempo: number | null;
  perfis: Perfil[];
  tipos: TipoAtendimento[];
  inicio: string;
  fim: string;
  cras: string | null;
  funcionario: string | null;
  /** Hoje (ISO): define o mês corrente (projeção e "Em risco"). */
  hoje: string;
}

/**
 * Pessoas que aparecem mesmo sem registro: perfis ativos do escopo (CRAS filtrado) que não são admin.
 * Quem tem registro ou meta no período entra de qualquer forma.
 */
export function pessoasDoEscopo(perfis: Perfil[], cras: string | null, funcionario: string | null): PessoaGestao[] {
  return perfis
    .filter((p) => (funcionario ? p.id === funcionario : p.ativo && p.papel !== 'admin' && !!p.cras_id && (!cras || p.cras_id === cras)))
    .map((p) => ({ id: p.id, nome: p.nome, avatar_path: p.avatar_path ?? null, cras_id: p.cras_id, ativo: p.ativo, papel: p.papel }));
}

export function montarVisao(e: EntradaVisao): VisaoDesempenho {
  const todos = new Map(e.perfis.map((p) => [p.id, p]));
  // Metas do servidor já vêm no escopo do filtro (p_cras/p_funcionario) e da RLS.
  const linhas = e.funcionario ? e.metasServidor.filter((l) => l.funcionario_id === e.funcionario) : e.metasServidor;
  const pessoas = [...pessoasDoEscopo(e.perfis, e.cras, e.funcionario)];
  const ids = new Set(pessoas.map((p) => p.id));
  for (const p of pessoasDasMetas(linhas)) if (!ids.has(p.id)) pessoas.push(p);
  const mesAtual = inicioDoMes(e.hoje);
  const base = desempenhoPorFuncionario(e.diario, [], pessoas, e.inicio, e.fim);
  const desempenho = aplicarMetasServidor(base, linhas, disponibilidadePorServidor(e.dias), mesAtual).map((d) => {
    const p = todos.get(d.funcionario_id);
    return p ? { ...d, nome: p.nome, avatar_path: p.avatar_path ?? null } : d;
  });
  const nomes = new Map<string, string>();
  for (const l of e.diario) nomes.set(l.funcionario_id, l.funcionario_nome);
  for (const l of linhas) nomes.set(l.funcionario_id, l.funcionario_nome);
  for (const p of e.perfis) nomes.set(p.id, p.nome);
  return {
    desempenho,
    indicadores: indicadoresV5(desempenho, linhas, mesAtual, e.comTempo),
    serie: serieDiariaV5(e.diario, linhas, e.dias, e.inicio, e.fim, e.funcionario),
    tipos: topTipos(e.porTipo, 10),
    matriz: matrizHoraria(e.horario),
    metas: linhas,
    nomes,
    nomesTipos: new Map(e.tipos.map((t) => [t.id, t.descricao])),
    mesAtual,
  };
}
