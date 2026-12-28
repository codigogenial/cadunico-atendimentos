import { describe, expect, it } from 'vitest';
import { mensagemErro } from '../src/lib/supabase';

describe('mensagemErro', () => {
  it.each([
    [{ message: 'Invalid login credentials' }, 'E-mail ou senha inválidos.'],
    [{ message: 'Email not confirmed' }, 'E-mail ainda não confirmado.'],
    [{ message: 'TypeError: Failed to fetch' }, 'Sem conexão com o servidor. Verifique a internet e tente novamente.'],
    [{ message: 'NetworkError when attempting to fetch resource.' }, 'Sem conexão com o servidor. Verifique a internet e tente novamente.'],
    [{ message: 'Load failed' }, 'Sem conexão com o servidor. Verifique a internet e tente novamente.'],
    [{ message: 'Email rate limit exceeded' }, 'Muitas tentativas. Aguarde alguns minutos e tente novamente.'],
    [{ message: 'New password should be different from the old password.' }, 'A nova senha deve ser diferente da atual.'],
    [{ message: 'Password should be at least 8 characters.' }, 'A senha não atende ao tamanho mínimo exigido.'],
    [{ message: 'JWT expired' }, 'Sua sessão expirou. Entre novamente.'],
    [{ message: 'Auth session missing!' }, 'Sua sessão expirou. Entre novamente.'],
    [{ code: '42501', message: 'new row violates row-level security policy for table "atendimentos"' }, 'Você não tem permissão para esta operação.'],
    [{ message: 'permission denied for table atendimentos' }, 'Você não tem permissão para esta operação.'],
    [{ code: '23505', message: 'duplicate key value violates unique constraint' }, 'Já existe um registro com esse valor.'],
    [{ code: '23503', message: 'violates foreign key constraint' }, 'Operação não permitida: o registro está vinculado a outros dados.'],
    [{ code: '23514', message: 'violates check constraint' }, 'Algum valor informado não é aceito pelo sistema.'],
    [{ code: 'P0001', message: 'Mensagem do trigger.' }, 'Mensagem do trigger.'],
  ])('%j → %s', (erro, esperado) => {
    expect(mensagemErro(erro)).toBe(esperado);
  });

  it('erro de trigger com errcode próprio (42501) vira mensagem de permissão', () => {
    expect(mensagemErro({ code: '42501', message: 'Perfil inexistente ou inativo.' })).toBe(
      'Você não tem permissão para esta operação.',
    );
  });

  it('mensagens desconhecidas são prefixadas com "Erro:"', () => {
    expect(mensagemErro({ message: 'algo estranho' })).toBe('Erro: algo estranho');
    expect(mensagemErro(new Error('falhou'))).toBe('Erro: falhou');
  });

  it('sem mensagem, null ou undefined → mensagem genérica em português', () => {
    const generica = 'Ocorreu um erro inesperado. Tente novamente.';
    expect(mensagemErro(null)).toBe(generica);
    expect(mensagemErro(undefined)).toBe(generica);
    expect(mensagemErro({})).toBe(generica);
    expect(mensagemErro({ code: 'P0001' })).toBe(generica);
  });
});
