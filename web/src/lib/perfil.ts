import { somenteDigitos } from './validacao';

/**
 * Máscara de telefone brasileiro: (88) 9999-9999 (fixo, 10 dígitos) ou (88) 99999-9999
 * (celular, 11 dígitos). Mantém só dígitos (máx. 11). Sem caracteres "pendurados" no fim,
 * para o Backspace funcionar naturalmente.
 */
export function mascararTelefone(texto: string | null | undefined): string {
  const d = somenteDigitos(texto).slice(0, 11);
  if (d.length === 0) return '';
  if (d.length <= 2) return `(${d}`;
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

/** Valida o telefone (só dígitos). Vazio é aceito aqui; quem exige o campo decide antes. */
export function validarTelefone(digitos: string): string | null {
  if (!digitos) return null;
  if (!/^\d{10,11}$/.test(digitos)) return 'Telefone incompleto: informe DDD + número, ex.: (88) 99999-9999.';
  if (digitos[0] === '0') return 'DDD inválido: não pode começar com 0.';
  if (digitos.length === 11 && digitos[2] !== '9') return 'Celular com 11 dígitos deve começar com 9 depois do DDD.';
  return null;
}

/** Nome de usuário: minúsculo, sem espaços nem "@" inicial. */
export function normalizarUsuario(texto: string | null | undefined): string {
  return (texto ?? '').trim().replace(/^@+/, '').toLowerCase();
}

export const REGEX_USUARIO = /^[a-z0-9._]{3,30}$/;

/** Valida o nome de usuário já normalizado. Vazio é aceito aqui; quem exige o campo decide antes. */
export function validarUsuario(usuario: string): string | null {
  if (!usuario) return null;
  if (usuario.length < 3) return 'O nome de usuário deve ter pelo menos 3 caracteres.';
  if (usuario.length > 30) return 'O nome de usuário deve ter no máximo 30 caracteres.';
  if (!REGEX_USUARIO.test(usuario)) return 'Use só letras minúsculas sem acento, números, ponto (.) ou sublinhado (_).';
  return null;
}

/** Erro de gravação do perfil com mensagem amigável para nome de usuário duplicado. */
export function ehUsuarioDuplicado(err: unknown): boolean {
  const e = (err ?? {}) as { code?: string; message?: string; details?: string };
  const texto = `${e.message ?? ''} ${e.details ?? ''}`;
  // 23505 (índice único) ou P0001 do trigger da v3 ("Este nome de usuário já está em uso.").
  return e.code === '23505' || /duplicate key|unique|já está em uso/i.test(texto);
}

export const MSG_USUARIO_DUPLICADO = 'Este nome de usuário já está em uso. Escolha outro.';

/** Contato para exibição: (88) 99999-9999 quando tem 10/11 dígitos; texto antigo volta como veio. */
export function formatarContato(contato: string | null | undefined): string {
  const v = (contato ?? '').trim();
  return /^\d{10,11}$/.test(v) ? mascararTelefone(v) : v;
}
