// QA v5/v5.1: mensagens do servidor repassadas em português e banco ANTERIOR à v5/v5.1 tratado com aviso
// (sem quebrar a tela). Formatos reais de erro do PostgREST.
import { describe, expect, it } from 'vitest';
import { mensagemErroGestao, mensagemErroMeta } from '../src/lib/dadosGestao';
import { mensagemErroMelhoria } from '../src/lib/melhorias';
import { mensagemErro } from '../src/lib/supabase';
import { colunaAusente } from '../src/lib/auth';

const AVISO_V5 = 'O banco de dados ainda não foi atualizado para a versão 5. Avise o administrador.';

describe('banco sem a v5', () => {
  const semFuncao = {
    code: 'PGRST202',
    message: 'Could not find the function public.desempenho_metas(p_cras, p_fim, p_funcionario, p_inicio) in the schema cache',
  };
  const semTabela = { code: 'PGRST205', message: "Could not find the table 'public.ausencias' in the schema cache" };
  const semColuna = { code: '42703', message: 'column metas.ativo does not exist' };

  it.each([semFuncao, semTabela, semColuna])('gestão mostra o aviso da versão 5 ($code)', (e) => {
    expect(mensagemErroGestao(e)).toBe(AVISO_V5);
  });

  it('melhorias e metas também', () => {
    expect(mensagemErroMelhoria({ code: 'PGRST202', message: 'Could not find the function public.criar_melhoria(...) in the schema cache' })).toBe(AVISO_V5);
    expect(mensagemErroMeta(semFuncao)).toBe(AVISO_V5);
  });
});

describe('mensagens das RPCs v5 repassadas como vieram', () => {
  it.each([
    ['42501', 'Mês encerrado: somente o administrador pode alterar, informando o motivo.'],
    ['P0001', 'Informe o motivo (10 a 500 caracteres) para alterar dados de mês encerrado.'],
    ['42501', 'A sua própria ausência deve ser registrada pelo administrador.'],
    ['P0001', 'Não informe diagnóstico ou CID: para atestado, deixe a observação em branco.'],
    ['P0001', 'Já existe ausência ativa que se sobrepõe a este período.'],
    ['23505', 'Já existe feriado nesta data para este CRAS.'],
    ['P0001', 'O período máximo é de 366 dias.'],
  ])('gestão %s: %s', (code, message) => {
    expect(mensagemErroGestao({ code, message })).toBe(message);
  });

  it.each([
    ['42501', 'Você não pode definir a sua própria meta.'],
    ['P0001', 'Escolha um tipo OU um grupo, não os dois.'],
    ['P0001', 'Grupo inexistente.'],
    ['23505', 'Já existe uma meta deste indicador (e tipo/grupo) para este funcionário neste mês.'],
    ['P0001', 'Meta inválida na posição 3 do lote.'],
  ])('meta %s: %s', (code, message) => {
    expect(mensagemErroMeta({ code, message })).toBe(message);
  });

  it.each([
    ['P0001', 'Limite de 10 solicitações por dia atingido.'],
    ['42501', 'Você não pode comentar nesta solicitação.'],
    ['P0001', 'O prazo de 15 minutos para corrigir o comentário terminou.'],
    ['P0001', 'Transição de estado não permitida: recebida → entregue.'],
    ['23505', 'Já existe esta versão.'],
  ])('melhoria %s: %s', (code, message) => {
    expect(mensagemErroMelhoria({ code, message })).toBe(message);
  });

  it('erro técnico com código conhecido não vaza o texto do Postgres', () => {
    const e = { code: '42501', message: 'new row violates row-level security policy for table "metas"' };
    expect(mensagemErroGestao(e)).not.toMatch(/row-level/);
    expect(mensagemErroMeta(e)).not.toMatch(/row-level/);
  });
});

describe('v5.1: senha_trocada e banco sem a coluna trocar_senha', () => {
  it('mensagens P0001 de senha_trocada chegam em português', () => {
    expect(mensagemErro({ code: 'P0001', message: 'Defina uma nova senha antes de continuar.' })).toBe('Defina uma nova senha antes de continuar.');
    expect(mensagemErro({ code: 'P0001', message: 'Sessão expirada. Entre novamente.' })).toBe('Sessão expirada. Entre novamente.');
  });

  it('colunaAusente reconhece o erro do PostgREST para trocar_senha inexistente (consulta repetida sem a coluna)', () => {
    expect(colunaAusente({ code: '42703', message: 'column perfis.trocar_senha does not exist' })).toBe(true);
    expect(colunaAusente({ code: 'PGRST204', message: "Could not find the 'trocar_senha' column of 'perfis' in the schema cache" })).toBe(true);
    expect(colunaAusente({ code: 'PGRST301', message: 'JWT expired' })).toBe(false);
    expect(colunaAusente(null)).toBe(false);
  });
});
