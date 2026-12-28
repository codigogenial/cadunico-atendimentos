// Contrato cliente × servidor (QA v5/v5.1): toda chamada .rpc('nome', { p_... }) do front e da Edge Function
// admin-usuarios precisa existir nas migrations com EXATAMENTE esses parâmetros, e nenhum parâmetro
// obrigatório (sem default) do SQL pode faltar. Análise estática: lê o texto dos arquivos (sem rede, sem banco).
import { describe, expect, it } from 'vitest';

const migrations = import.meta.glob('../../supabase/migrations/*.sql', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const fontes = import.meta.glob(['../src/**/*.ts', '../src/**/*.tsx', '!../src/**/*.test.ts', '!../src/**/*.test.tsx'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;
const edge = import.meta.glob('../../supabase/functions/admin-usuarios/index.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

interface Assinatura {
  params: { nome: string; temDefault: boolean }[];
  arquivo: string;
}

/** Trecho entre o parêntese de abertura em `inicio` e o fechamento correspondente. */
function balanceado(texto: string, inicio: number, abre = '(', fecha = ')'): string {
  let nivel = 0;
  for (let i = inicio; i < texto.length; i++) {
    if (texto[i] === abre) nivel++;
    else if (texto[i] === fecha && --nivel === 0) return texto.slice(inicio + 1, i);
  }
  throw new Error('parênteses desbalanceados');
}

function dividirNivelZero(s: string): string[] {
  const partes: string[] = [];
  let nivel = 0;
  let atual = '';
  for (const c of s) {
    if (c === '(' || c === '[' || c === '{') nivel++;
    if (c === ')' || c === ']' || c === '}') nivel--;
    if (c === ',' && nivel === 0) {
      partes.push(atual);
      atual = '';
    } else atual += c;
  }
  if (atual.trim()) partes.push(atual);
  return partes;
}

/** Assinaturas de public.* (a última migration, em ordem de nome, prevalece — create or replace). */
function assinaturasSQL(): Map<string, Assinatura> {
  const mapa = new Map<string, Assinatura>();
  for (const arquivo of Object.keys(migrations).sort()) {
    const sql = migrations[arquivo].replace(/--[^\n]*/g, '');
    const re = /create\s+or\s+replace\s+function\s+public\.(\w+)\s*\(/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(sql))) {
      const corpo = balanceado(sql, m.index + m[0].length - 1);
      const params = dividirNivelZero(corpo)
        .map((p) => p.trim())
        .filter(Boolean)
        .map((p) => ({ nome: p.split(/\s+/)[0].toLowerCase(), temDefault: /\bdefault\b|=/i.test(p) }));
      mapa.set(m[1].toLowerCase(), { params, arquivo });
    }
  }
  return mapa;
}

interface Chamada {
  arquivo: string;
  nome: string;
  /** null = argumento não literal (resolvido à parte). */
  chaves: string[] | null;
}

function chamadasRpc(arquivos: Record<string, string>): Chamada[] {
  const saida: Chamada[] = [];
  for (const [arquivo, texto] of Object.entries(arquivos)) {
    const re = /\.rpc\(\s*['"](\w+)['"]\s*(,\s*)?/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(texto))) {
      const resto = texto.slice(m.index + m[0].length);
      if (!m[2]) {
        saida.push({ arquivo, nome: m[1], chaves: [] });
      } else if (resto.startsWith('{')) {
        const obj = balanceado(resto, 0, '{', '}');
        // só as chaves de primeiro nível do objeto literal
        const chaves = dividirNivelZero(obj)
          .map((p) => /^\s*(\w+)\s*(:|$)/.exec(p)?.[1])
          .filter((x): x is string => !!x);
        saida.push({ arquivo, nome: m[1], chaves });
      } else {
        saida.push({ arquivo, nome: m[1], chaves: null });
      }
    }
  }
  return saida;
}

const sql = assinaturasSQL();
const doFront = chamadasRpc(fontes);
const daEdge = chamadasRpc(edge);

/** dadosGestao.ts usa params(f) = { p_inicio, p_fim, p_cras, p_funcionario } nas RPCs de período. */
function chavesParams(): string[] {
  const texto = Object.entries(fontes).find(([k]) => k.endsWith('/lib/dadosGestao.ts'))?.[1] ?? '';
  const corpo = /function params\([^)]*\)\s*\{\s*return\s*(\{[^}]*\})/.exec(texto)?.[1] ?? '{}';
  return [...corpo.matchAll(/(p_\w+)\s*:/g)].map((x) => x[1]);
}

describe('contrato das RPCs (front e Edge Function × migrations)', () => {
  it('as migrations e as fontes foram encontradas', () => {
    expect(Object.keys(migrations).some((k) => k.endsWith('20261228050000_v5.sql'))).toBe(true);
    expect(Object.keys(migrations).some((k) => k.endsWith('20261228060000_v5_1.sql'))).toBe(true);
    expect(Object.keys(edge)).toHaveLength(1);
    expect(sql.has('senha_trocada')).toBe(true);
    expect(sql.get('salvar_ausencia')?.params.map((p) => p.nome)).toEqual([
      'p_id', 'p_funcionario', 'p_inicio', 'p_fim', 'p_categoria', 'p_meio_periodo', 'p_observacao', 'p_motivo',
    ]);
    expect(doFront.length).toBeGreaterThan(30);
    expect(daEdge.map((c) => c.nome).sort()).toEqual(['admin_usuario_concluir_cadastro', 'admin_usuario_concluir_redefinicao']);
  });

  const todas = [...doFront, ...daEdge];
  it.each(todas.map((c) => [`${c.nome} (${c.arquivo.replace(/^.*\/(src|functions)\//, '$1/')})`, c] as const))(
    '%s: nome e parâmetros batem com o SQL',
    (_rotulo, c) => {
      const ass = sql.get(c.nome);
      expect(ass, `função public.${c.nome} não existe nas migrations`).toBeDefined();
      const chaves = c.chaves ?? chavesParams();
      expect(chaves.length, `não foi possível ler os argumentos de ${c.nome}`).toBeGreaterThanOrEqual(c.chaves === null ? 1 : 0);
      const nomesSQL = ass!.params.map((p) => p.nome);
      for (const k of chaves) expect(nomesSQL, `${c.nome}: parâmetro ${k} não existe no SQL`).toContain(k);
      for (const p of ass!.params) {
        if (!p.temDefault) expect(chaves, `${c.nome}: parâmetro obrigatório ${p.nome} não é enviado`).toContain(p.nome);
      }
    },
  );

  it('o analisador lê chaves de primeiro nível (inclusive com ternário, array e objeto aninhado)', () => {
    const [c] = chamadasRpc({ 'x.ts': "supabase.rpc('salvar_meta', { p_id: a ? b : c, p_lista: [1, 2], p_obj: { x: 1, y: 2 }, p_f: f(a, b) })" });
    expect(c).toEqual({ arquivo: 'x.ts', nome: 'salvar_meta', chaves: ['p_id', 'p_lista', 'p_obj', 'p_f'] });
  });

  it('RPCs internas/service_role nunca são chamadas pelo navegador', () => {
    const proibidas = doFront.filter((c) => c.nome.startsWith('_') || c.nome.startsWith('admin_usuario_'));
    expect(proibidas).toEqual([]);
  });
});
