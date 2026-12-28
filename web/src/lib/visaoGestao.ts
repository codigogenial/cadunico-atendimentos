import {
  desempenhoPorFuncionario,
  indicadoresGerais,
  matrizHoraria,
  progressoDasMetas,
  serieDiaria,
  topTipos,
  type LinhaDiaria,
  type LinhaHoraria,
  type Meta,
  type PessoaGestao,
} from './gestao';
import type { LinhaRelatorio, Perfil, TipoAtendimento } from './types';
import type { VisaoDesempenho } from '../components/gestao/PainelDesempenho';

export interface EntradaVisao {
  diario: LinhaDiaria[];
  horario: LinhaHoraria[];
  porTipo: LinhaRelatorio[];
  metas: Meta[];
  perfis: Perfil[];
  tipos: TipoAtendimento[];
  inicio: string;
  fim: string;
  cras: string | null;
  funcionario: string | null;
  /** Hoje (ISO), para o status "Em risco" do mês corrente. */
  hoje?: string;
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
  const pessoas = pessoasDoEscopo(e.perfis, e.cras, e.funcionario);
  // Perfis fora do escopo ainda dão nome/foto a quem aparece nos dados.
  const todos = new Map(e.perfis.map((p) => [p.id, p]));
  // Metas só de quem está no escopo (o select de metas traz tudo o que o RLS permite).
  const noEscopo = new Set([...pessoas.map((p) => p.id), ...e.diario.map((l) => l.funcionario_id)]);
  const metas = e.funcionario
    ? e.metas.filter((m) => m.funcionario_id === e.funcionario)
    : e.cras
      ? e.metas.filter((m) => noEscopo.has(m.funcionario_id))
      : e.metas;
  const desempenho = desempenhoPorFuncionario(e.diario, metas, pessoas, e.inicio, e.fim, e.hoje).map((d) => {
    const p = todos.get(d.funcionario_id);
    return p ? { ...d, nome: p.nome, avatar_path: p.avatar_path ?? null } : d;
  });
  const nomes = new Map<string, string>();
  for (const l of e.diario) nomes.set(l.funcionario_id, l.funcionario_nome);
  for (const p of e.perfis) nomes.set(p.id, p.nome);
  return {
    desempenho,
    indicadores: indicadoresGerais(desempenho),
    serie: serieDiaria(e.diario, metas, e.inicio, e.fim, e.funcionario),
    tipos: topTipos(e.porTipo, 10),
    matriz: matrizHoraria(e.horario),
    progresso: progressoDasMetas(metas, e.diario, e.porTipo, e.inicio, e.fim, e.hoje),
    nomes,
    nomesTipos: new Map(e.tipos.map((t) => [t.id, t.descricao])),
  };
}
