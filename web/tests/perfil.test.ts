import { describe, expect, it } from 'vitest';
import {
  ehUsuarioDuplicado,
  mascararTelefone,
  normalizarUsuario,
  validarTelefone,
  validarUsuario,
} from '../src/lib/perfil';
import { recorteCentral, validarArquivoImagem } from '../src/lib/avatar';
import { validarMeuPerfil } from '../src/pages/MeuPerfil';

describe('máscara de telefone', () => {
  it('formata progressivamente (88) 99999-9999', () => {
    expect(mascararTelefone('')).toBe('');
    expect(mascararTelefone('8')).toBe('(8');
    expect(mascararTelefone('88')).toBe('(88');
    expect(mascararTelefone('889')).toBe('(88) 9');
    expect(mascararTelefone('889999')).toBe('(88) 9999');
    expect(mascararTelefone('8899999')).toBe('(88) 9999-9');
    expect(mascararTelefone('8836661234')).toBe('(88) 3666-1234');
    expect(mascararTelefone('88999991234')).toBe('(88) 99999-1234');
  });
  it('ignora não dígitos, corta em 11 e aceita valor colado', () => {
    expect(mascararTelefone('(88) 99999-1234 ramal 5')).toBe('(88) 99999-1234');
    expect(mascararTelefone('+55 88 9')).toBe('(55) 889');
    expect(mascararTelefone(null)).toBe('');
  });
  it('Backspace funciona: apagar o ")" volta a ter só o DDD', () => {
    expect(mascararTelefone('(88) ')).toBe('(88');
    expect(mascararTelefone('(88')).toBe('(88');
  });
});

describe('validação de telefone', () => {
  it('aceita 10 ou 11 dígitos; vazio é aceito pela lib', () => {
    expect(validarTelefone('8836661234')).toBeNull();
    expect(validarTelefone('88999991234')).toBeNull();
    expect(validarTelefone('')).toBeNull();
  });
  it('rejeita incompleto, DDD com 0 e celular sem 9', () => {
    expect(validarTelefone('889999')).toMatch(/incompleto/);
    expect(validarTelefone('0899999123')).toMatch(/DDD/);
    expect(validarTelefone('88899991234')).toMatch(/começar com 9/);
  });
});

describe('nome de usuário', () => {
  it('normaliza para minúsculas, sem espaços nas pontas e sem @ inicial', () => {
    expect(normalizarUsuario('  @Maria.Silva ')).toBe('maria.silva');
  });
  it('valida ^[a-z0-9._]{3,30}$', () => {
    expect(validarUsuario('maria_s.2')).toBeNull();
    expect(validarUsuario('ab')).toMatch(/pelo menos 3/);
    expect(validarUsuario('a'.repeat(31))).toMatch(/no máximo 30/);
    expect(validarUsuario('joão')).toMatch(/minúsculas sem acento/);
    expect(validarUsuario('maria silva')).toMatch(/minúsculas/);
    expect(validarUsuario('maria-silva')).toMatch(/minúsculas/);
  });
  it('reconhece duplicado (23505 do índice ou P0001 do trigger)', () => {
    expect(ehUsuarioDuplicado({ code: '23505', message: 'duplicate key value violates unique constraint' })).toBe(true);
    expect(ehUsuarioDuplicado({ code: 'P0001', message: 'Este nome de usuário já está em uso.' })).toBe(true);
    expect(ehUsuarioDuplicado({ code: '42501', message: 'permission denied' })).toBe(false);
    expect(ehUsuarioDuplicado(null)).toBe(false);
  });
});

describe('Meu perfil — validação do formulário', () => {
  it('exige nome, usuário e telefone válidos', () => {
    expect(validarMeuPerfil({ nome: 'Ana', usuario: 'ana.s', telefone: '(88) 99999-1234' })).toEqual({});
    expect(validarMeuPerfil({ nome: ' ', usuario: '', telefone: '' })).toEqual({
      nome: 'Informe seu nome.',
      usuario: 'Escolha um nome de usuário.',
      telefone: 'Informe seu telefone com DDD.',
    });
    expect(validarMeuPerfil({ nome: 'Ana', usuario: 'a b', telefone: '(88) 9' })).toMatchObject({
      usuario: expect.stringMatching(/minúsculas/),
      telefone: expect.stringMatching(/incompleto/),
    });
  });
});

describe('foto de perfil — validação e recorte', () => {
  it('aceita JPG/PNG/WEBP até 5 MB', () => {
    expect(validarArquivoImagem({ type: 'image/jpeg', size: 1000 })).toBeNull();
    expect(validarArquivoImagem({ type: 'image/webp', size: 5 * 1024 * 1024 })).toBeNull();
    expect(validarArquivoImagem({ type: 'image/gif', size: 1000 })).toMatch(/Formato não aceito/);
    expect(validarArquivoImagem({ type: 'image/svg+xml', size: 1000 })).toMatch(/Formato não aceito/);
    expect(validarArquivoImagem({ type: 'image/png', size: 5 * 1024 * 1024 + 1 })).toMatch(/máximo 5 MB/);
    expect(validarArquivoImagem({ type: 'image/png', size: 0 })).toMatch(/vazio/);
  });
  it('recorte quadrado central', () => {
    expect(recorteCentral(400, 300)).toEqual({ sx: 50, sy: 0, lado: 300 });
    expect(recorteCentral(300, 401)).toEqual({ sx: 0, sy: 50, lado: 300 });
    expect(recorteCentral(256, 256)).toEqual({ sx: 0, sy: 0, lado: 256 });
  });
});
