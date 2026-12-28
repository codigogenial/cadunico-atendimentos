/** Remove tudo que não for dígito (0-9). */
export function somenteDigitos(valor: string | null | undefined): string {
  return (valor ?? '').replace(/\D+/g, '');
}

const PESOS_NIS = [3, 2, 9, 8, 7, 6, 5, 4, 3, 2] as const;

/**
 * Valida NIS/PIS/PASEP/NIT: exatamente 11 dígitos (sem máscara) e dígito verificador correto.
 * Pesos 3,2,9,8,7,6,5,4,3,2 sobre os 10 primeiros dígitos; resto = soma % 11;
 * dv = resto < 2 ? 0 : 11 - resto. Sequências de um único dígito repetido são rejeitadas.
 */
export function validarNIS(nis: string): boolean {
  if (typeof nis !== 'string' || !/^\d{11}$/.test(nis)) return false;
  if (/^(\d)\1{10}$/.test(nis)) return false;
  let soma = 0;
  for (let i = 0; i < 10; i++) soma += Number(nis[i]) * PESOS_NIS[i];
  const resto = soma % 11;
  const dv = resto < 2 ? 0 : 11 - resto;
  return dv === Number(nis[10]);
}

/** Código familiar: opcional; quando informado, somente dígitos, de 1 a 11. */
export function validarCodigoFamiliar(codigo: string): boolean {
  return /^\d{1,11}$/.test(codigo);
}

/**
 * Nome do responsável familiar: só letras (com acentos), espaços, apóstrofo, hífen e ponto;
 * pelo menos 3 letras. Retorna a mensagem de erro ou null. (Vazio é tratado por quem chama.)
 */
export function validarNomeRF(nome: string): string | null {
  const t = (nome ?? '').trim();
  if (/\d/.test(t)) return 'O nome do responsável familiar não pode conter números.';
  if (!/^[\p{L}\p{M}\s'’.-]+$/u.test(t)) return 'Use só letras, espaços, apóstrofo, hífen ou ponto no nome do responsável familiar.';
  if ((t.match(/\p{L}/gu) ?? []).length < 3) return 'Informe o nome completo (mínimo 3 letras).';
  return null;
}

/** Contato (telefone): opcional; se informado, só dígitos, 10 ou 11 (DDD + número). */
export function validarContato(digitos: string): string | null {
  if (!digitos) return null;
  return /^\d{10,11}$/.test(digitos) ? null : 'Contato inválido: informe DDD + número (10 ou 11 dígitos).';
}
