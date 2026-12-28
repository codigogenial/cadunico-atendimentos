/**
 * v5.1 — Cadastro de usuários pelo app (ARQUITETURA.md seção 12).
 * Cliente da Edge Function `admin-usuarios` e validações que espelham as da função.
 * A senha provisória nunca é guardada aqui: volta para quem chamou e só vive no estado local do diálogo.
 */
import { supabase } from './supabase';
import { normalizarUsuario, validarTelefone, validarUsuario } from './perfil';
import { somenteDigitos } from './validacao';
import type { Cras, Papel } from './types';

export const MSG_NAO_ATIVADO = 'O cadastro pelo aplicativo ainda não foi ativado. Veja docs/DEPLOY.md (1.2.1).';
const MSG_GENERICA = 'Não foi possível concluir a operação. Tente novamente em instantes.';
const MSG_SEM_CONEXAO = 'Sem conexão com o servidor. Verifique a internet e tente novamente.';

const EMAIL_RE = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
// eslint-disable-next-line no-control-regex
const CONTROLE_RE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
const PAPEIS: readonly Papel[] = ['funcionario', 'coordenador', 'admin'];

export interface FormNovoUsuario {
  nome: string;
  email: string;
  /** Pode vir com máscara; só os dígitos são enviados. */
  telefone: string;
  usuario: string;
  papel: Papel | '';
  cras_id: string;
}

export type CampoNovoUsuario = keyof FormNovoUsuario;

export interface PedidoCriar {
  acao: 'criar';
  nome: string;
  email: string;
  telefone: string | null;
  usuario: string | null;
  papel: Papel;
  cras_id: string | null;
}

export type ResultadoValidacao =
  | { ok: true; pedido: PedidoCriar }
  | { ok: false; erros: Partial<Record<CampoNovoUsuario, string>> };

/** Valida o formulário "Novo usuário" com as mesmas regras da Edge Function. */
export function validarNovoUsuario(f: FormNovoUsuario, crasAtivos: Pick<Cras, 'id' | 'ativo'>[]): ResultadoValidacao {
  const erros: Partial<Record<CampoNovoUsuario, string>> = {};

  const nome = f.nome.trim().replace(/\s+/g, ' ');
  if (!nome) erros.nome = 'Informe o nome.';
  else if (CONTROLE_RE.test(nome)) erros.nome = 'O nome contém caracteres inválidos.';
  else if (nome.length < 3 || nome.length > 120) erros.nome = 'O nome deve ter de 3 a 120 caracteres.';

  const email = f.email.trim().toLowerCase();
  const local = email.split('@')[0] ?? '';
  if (!email) erros.email = 'Informe o e-mail.';
  else if (email.length > 254 || local.length > 64 || !EMAIL_RE.test(email) || email.includes('..')) erros.email = 'E-mail inválido.';

  const telefone = somenteDigitos(f.telefone);
  const erroTel = validarTelefone(telefone);
  if (erroTel) erros.telefone = erroTel;

  const usuario = normalizarUsuario(f.usuario);
  const erroUsu = validarUsuario(usuario);
  if (erroUsu) erros.usuario = erroUsu;

  if (!f.papel || !PAPEIS.includes(f.papel)) erros.papel = 'Escolha o papel.';

  const cras = f.cras_id.trim();
  if (cras) {
    if (!crasAtivos.some((c) => c.id === cras && c.ativo)) erros.cras_id = 'CRAS inexistente ou inativo.';
  } else if (f.papel !== 'admin') {
    erros.cras_id = 'Informe o CRAS do usuário.';
  }

  if (Object.keys(erros).length > 0) return { ok: false, erros };
  return {
    ok: true,
    pedido: {
      acao: 'criar',
      nome,
      email,
      telefone: telefone || null,
      usuario: usuario || null,
      papel: f.papel as Papel,
      cras_id: cras || null,
    },
  };
}

export type Resultado<T> = { ok: true; dados: T } | { ok: false; erro: string };

export interface RespostaCriar {
  id: string;
  senha_provisoria: string;
}
export interface RespostaRedefinir {
  senha_provisoria: string;
  sessoes_encerradas?: boolean;
}

function textoErro(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v.trim().slice(0, 300) : null;
}

/** Converte o erro de `functions.invoke` em mensagem em português (usa o {erro} da função quando houver). */
async function traduzirErro(error: unknown): Promise<string> {
  const ctx = (error as { context?: unknown } | null)?.context as
    | { status?: unknown; json?: () => Promise<unknown>; clone?: () => { json: () => Promise<unknown> } }
    | undefined;
  const ehResposta = !!ctx && typeof ctx.status === 'number' && typeof ctx.json === 'function';
  if (!ehResposta) {
    // FunctionsFetchError (sem resposta): função não publicada, CORS recusado ou sem internet.
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return MSG_SEM_CONEXAO;
    return MSG_NAO_ATIVADO;
  }
  let corpo: unknown = null;
  try {
    corpo = await (typeof ctx.clone === 'function' ? ctx.clone().json() : ctx.json!());
  } catch {
    corpo = null;
  }
  const msg = textoErro((corpo as { erro?: unknown } | null)?.erro);
  if (msg) return msg;
  const status = ctx.status as number;
  if (status === 404) return MSG_NAO_ATIVADO; // gateway: função inexistente
  if (status === 401) return 'Sua sessão expirou. Entre novamente.';
  if (status === 403) return 'Somente administradores ativos podem gerenciar usuários.';
  return MSG_GENERICA;
}

async function chamar(body: Record<string, unknown>): Promise<Resultado<Record<string, unknown>>> {
  try {
    const { data, error } = await supabase.functions.invoke('admin-usuarios', { body });
    if (error) return { ok: false, erro: await traduzirErro(error) };
    if (typeof data !== 'object' || data === null) return { ok: false, erro: 'Resposta inesperada do servidor.' };
    return { ok: true, dados: data as Record<string, unknown> };
  } catch {
    return { ok: false, erro: MSG_NAO_ATIVADO };
  }
}

export async function criarUsuario(pedido: PedidoCriar): Promise<Resultado<RespostaCriar>> {
  const r = await chamar({ ...pedido });
  if (!r.ok) return r;
  const senha = r.dados.senha_provisoria;
  if (typeof senha !== 'string' || !senha) return { ok: false, erro: 'Resposta inesperada do servidor.' };
  return { ok: true, dados: { id: String(r.dados.id ?? ''), senha_provisoria: senha } };
}

export async function redefinirSenhaProvisoria(userId: string): Promise<Resultado<RespostaRedefinir>> {
  const r = await chamar({ acao: 'redefinir_senha', user_id: userId });
  if (!r.ok) return r;
  const senha = r.dados.senha_provisoria;
  if (typeof senha !== 'string' || !senha) return { ok: false, erro: 'Resposta inesperada do servidor.' };
  return { ok: true, dados: { senha_provisoria: senha, sessoes_encerradas: r.dados.sessoes_encerradas === true } };
}

/* ------------------------------ Nova senha (troca obrigatória) ------------------------------ */

export const SENHA_MINIMO = 8;

export interface RequisitosSenha {
  tamanho: boolean;
  letra: boolean;
  numero: boolean;
}

export function requisitosSenha(senha: string): RequisitosSenha {
  return { tamanho: senha.length >= SENHA_MINIMO, letra: /\p{L}/u.test(senha), numero: /\d/.test(senha) };
}

/** Mensagem de erro da nova senha (null = válida). */
export function erroNovaSenha(senha: string, confirmacao: string): string | null {
  const r = requisitosSenha(senha);
  if (!r.tamanho) return `A senha deve ter pelo menos ${SENHA_MINIMO} caracteres.`;
  if (!r.letra || !r.numero) return 'A senha deve ter pelo menos uma letra e um número.';
  if (senha !== confirmacao) return 'A confirmação não confere com a nova senha.';
  return null;
}
