import { describe, expect, it } from 'vitest';
import { validarFormulario } from '../src/components/FormAtendimento';

const HOJE = '2026-12-28';
const base = {
  data: HOJE,
  nis: '12345678900',
  codigo_familiar: '',
  nome_rf: 'Maria José',
  endereco: 'Rua das Flores, 10',
  referencia: '',
  contato: '',
  observacoes: '',
  acoes_realizadas: 'Orientação sobre o cadastro',
};

describe('validarFormulario', () => {
  it('formulário mínimo válido (data, NIS, nome, 1 tipo, endereço, ações) não tem erros', () => {
    expect(validarFormulario(base, [1], HOJE)).toEqual({});
  });

  it('aceita data passada e NIS/código válidos', () => {
    expect(validarFormulario({ ...base, data: '2026-12-01', nis: '12345678900', codigo_familiar: '0123' }, [1, 2], HOJE)).toEqual({});
  });

  it('rejeita data futura', () => {
    expect(validarFormulario({ ...base, data: '2026-12-29' }, [1], HOJE).data).toBe('A data não pode ser futura.');
    expect(validarFormulario({ ...base, data: '2027-01-01' }, [1], HOJE).data).toBeDefined();
  });

  it('rejeita data vazia ou malformada', () => {
    expect(validarFormulario({ ...base, data: '' }, [1], HOJE).data).toBe('Informe a data do atendimento (dd/mm/aaaa).');
    expect(validarFormulario({ ...base, data: '28/12/2026' }, [1], HOJE).data).toBe('Data inválida. Use o formato dd/mm/aaaa.');
    expect(validarFormulario({ ...base, data: '2026-02-30' }, [1], HOJE).data).toBe('Data inválida. Use o formato dd/mm/aaaa.');
  });

  it('rejeita NIS inválido (DV errado ou tamanho)', () => {
    expect(validarFormulario({ ...base, nis: '12345678901' }, [1], HOJE).nis).toMatch(/NIS inválido/);
    expect(validarFormulario({ ...base, nis: '123' }, [1], HOJE).nis).toMatch(/NIS inválido/);
    expect(validarFormulario({ ...base, nis: '11111111111' }, [1], HOJE).nis).toMatch(/NIS inválido/);
  });

  it('v3: NIS, endereço e ações realizadas são obrigatórios', () => {
    expect(validarFormulario({ ...base, nis: '' }, [1], HOJE).nis).toBe('Informe o NIS (11 dígitos).');
    expect(validarFormulario({ ...base, endereco: '   ' }, [1], HOJE).endereco).toBe('Informe o endereço.');
    expect(validarFormulario({ ...base, acoes_realizadas: '' }, [1], HOJE).acoes_realizadas).toBe('Descreva as ações realizadas.');
  });

  it('rejeita código familiar com mais de 11 dígitos ou não numérico', () => {
    expect(validarFormulario({ ...base, codigo_familiar: '123456789012' }, [1], HOJE).codigo_familiar).toBeDefined();
    expect(validarFormulario({ ...base, codigo_familiar: '12a' }, [1], HOJE).codigo_familiar).toBeDefined();
  });

  it('rejeita nome vazio ou só com espaços', () => {
    expect(validarFormulario({ ...base, nome_rf: '' }, [1], HOJE).nome_rf).toBe('Informe o nome do responsável familiar.');
    expect(validarFormulario({ ...base, nome_rf: '   ' }, [1], HOJE).nome_rf).toBe('Informe o nome do responsável familiar.');
  });

  it('rejeita nome com mais de 200 caracteres (limite do banco)', () => {
    expect(validarFormulario({ ...base, nome_rf: 'a'.repeat(201) }, [1], HOJE).nome_rf).toMatch(/máximo 200/);
    expect(validarFormulario({ ...base, nome_rf: 'a'.repeat(200) }, [1], HOJE).nome_rf).toBeUndefined();
  });

  it('nome do RF: sem números, só letras/espaço/apóstrofo/hífen/ponto, mínimo 3 letras', () => {
    expect(validarFormulario({ ...base, nome_rf: 'Maria 2' }, [1], HOJE).nome_rf).toBe('O nome do responsável familiar não pode conter números.');
    expect(validarFormulario({ ...base, nome_rf: 'Jo' }, [1], HOJE).nome_rf).toBe('Informe o nome completo (mínimo 3 letras).');
    expect(validarFormulario({ ...base, nome_rf: 'Maria D\'Ávila-Sá Jr.' }, [1], HOJE).nome_rf).toBeUndefined();
  });

  it('contato: opcional; se preenchido, 10 ou 11 dígitos', () => {
    expect(validarFormulario({ ...base, contato: '' }, [1], HOJE).contato).toBeUndefined();
    expect(validarFormulario({ ...base, contato: '8836661234' }, [1], HOJE).contato).toBeUndefined();
    expect(validarFormulario({ ...base, contato: '(88) 99999-1234' }, [1], HOJE).contato).toBeUndefined();
    expect(validarFormulario({ ...base, contato: '8899' }, [1], HOJE).contato).toBe('Contato inválido: informe DDD + número (10 ou 11 dígitos).');
  });

  it('exige pelo menos um tipo de atendimento', () => {
    expect(validarFormulario(base, [], HOJE).tipos).toBe('Selecione pelo menos um tipo de atendimento.');
  });

  it('acumula vários erros na ordem dos campos (para focar o primeiro)', () => {
    const e = validarFormulario({ ...base, data: '2030-01-01', nis: '1', nome_rf: '', endereco: '', acoes_realizadas: '' }, [], HOJE);
    expect(Object.keys(e)).toEqual(['data', 'nis', 'nome_rf', 'tipos', 'endereco', 'acoes_realizadas']);
  });
});
