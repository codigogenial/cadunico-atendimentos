import { describe, expect, it } from 'vitest';
import { validarContato, validarNomeRF } from '../src/lib/validacao';
import { formatarContato } from '../src/lib/perfil';
import { formatarValorCampo } from '../src/lib/correcoes';
import { paraCampos, valoresIniciais } from '../src/components/CamposAtendimento';

describe('validarNomeRF', () => {
  it('aceita letras com acento, espaços, apóstrofo, hífen e ponto', () => {
    for (const n of ['Maria José', 'JOÃO DA SILVA', "Ana D'Ávila", 'Ana d’Ávila', 'Maria-Clara', 'José Jr.', 'Lúcia Çá']) {
      expect(validarNomeRF(n), n).toBeNull();
    }
  });
  it('rejeita números', () => {
    expect(validarNomeRF('Maria 2')).toBe('O nome do responsável familiar não pode conter números.');
    expect(validarNomeRF('12345678900')).toBe('O nome do responsável familiar não pode conter números.');
  });
  it('rejeita símbolos e exige 3 letras', () => {
    expect(validarNomeRF('Maria @')).toMatch(/Use só letras/);
    expect(validarNomeRF('Jo')).toBe('Informe o nome completo (mínimo 3 letras).');
    expect(validarNomeRF("A.-'")).toBe('Informe o nome completo (mínimo 3 letras).');
  });
});

describe('contato (telefone)', () => {
  it('opcional; 10 ou 11 dígitos', () => {
    expect(validarContato('')).toBeNull();
    expect(validarContato('8836661234')).toBeNull();
    expect(validarContato('88999991234')).toBeNull();
    expect(validarContato('889999')).toBe('Contato inválido: informe DDD + número (10 ou 11 dígitos).');
  });
  it('exibição formatada; valores antigos em texto livre ficam como estão', () => {
    expect(formatarContato('88999991234')).toBe('(88) 99999-1234');
    expect(formatarContato('8836661234')).toBe('(88) 3666-1234');
    expect(formatarContato('recado com vizinha')).toBe('recado com vizinha');
    expect(formatarContato(null)).toBe('');
    expect(formatarValorCampo('contato', '88999991234')).toBe('(88) 99999-1234');
  });
  it('formulário guarda só dígitos e envia só dígitos', () => {
    const v = valoresIniciais({ contato: 'tel (88) 99999-1234' } as never);
    expect(v.contato).toBe('88999991234');
    expect(paraCampos({ ...v, contato: '(88) 3666-1234' }).contato).toBe('8836661234');
    expect(paraCampos({ ...v, contato: '' }).contato).toBeNull();
  });
});
