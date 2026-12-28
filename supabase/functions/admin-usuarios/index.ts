// =============================================================================
// Edge Function admin-usuarios — Apontamento de Atendimentos v5.1
// Contrato: /ARQUITETURA.md seção 12.2. Arquivo único (pode ser colado no editor do
// painel do Supabase: Edge Functions -> Deploy a new function -> Via Editor).
//
// POST {acao:"criar", nome, email, telefone?, usuario?, papel, cras_id}
//   -> 200 {id, senha_provisoria}
// POST {acao:"redefinir_senha", user_id}
//   -> 200 {senha_provisoria, sessoes_encerradas}
// Erros: {erro:"<mensagem em português>"} com status 400/401/403/404/405/409/413/500.
//
// Segurança: verify_jwt ligado; o chamador precisa ser admin ATIVO (consultado com a
// service_role, que existe só aqui no servidor do Supabase); CORS só para SITE_ORIGINS;
// nunca registra senha, e-mail, telefone ou token em log; respostas com no-store.
// =============================================================================
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

// ----------------------------------------------------------------------------- tipos
export type Papel = "funcionario" | "coordenador" | "admin";

export interface PedidoCriar {
  acao: "criar";
  nome: string;
  email: string;
  telefone: string | null;
  usuario: string | null;
  papel: Papel;
  cras_id: string | null;
}

export interface PedidoRedefinir {
  acao: "redefinir_senha";
  user_id: string;
}

export type Pedido = PedidoCriar | PedidoRedefinir;

export type Validacao<T> = { ok: true; valor: T } | { ok: false; erro: string };

export class ErroHttp extends Error {
  constructor(public status: number, mensagem: string) {
    super(mensagem);
  }
}

// ----------------------------------------------------------------------------- constantes
export const TAMANHO_MAXIMO_CORPO = 8 * 1024;
export const PAPEIS: readonly Papel[] = ["funcionario", "coordenador", "admin"];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
const USUARIO_RE = /^[a-z0-9._]{3,30}$/;
// deno-lint-ignore no-control-regex
const CONTROLE_RE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;

const MSG = {
  somenteAdmin: "Somente administradores ativos podem gerenciar usuários.",
  sessao: "Sessão inválida ou expirada. Entre novamente.",
  trocarSenha: "Defina sua nova senha antes de gerenciar usuários.",
  interno: "Erro interno. Tente novamente em instantes.",
  emailExiste: "Já existe um usuário com este e-mail.",
  usuarioExiste: "Este nome de usuário já está em uso.",
  naoEncontrado: "Usuário não encontrado.",
  inativo: "Só é possível gerar senha provisória para usuários ativos.",
  proprio: "Você não pode gerar senha provisória para si mesmo.",
  config: "Função não configurada: defina o segredo SITE_ORIGINS.",
  origem: "Origem não permitida.",
  metodo: "Método não permitido. Use POST.",
  json: "Corpo da requisição inválido: envie um JSON.",
  grande: "Requisição grande demais.",
};

// ----------------------------------------------------------------------------- senha provisória
// Sem caracteres ambíguos: sem I, O, l, o, 0, 1 (e sem símbolos parecidos com letras).
export const MAIUSCULAS = "ABCDEFGHJKLMNPQRSTUVWXYZ";
export const MINUSCULAS = "abcdefghijkmnpqrstuvwxyz";
export const DIGITOS = "23456789";
export const SIMBOLOS = "#%+=?@";
export const TAMANHO_SENHA = 14;

/** Inteiro uniforme em [0, max) com crypto.getRandomValues (amostragem por rejeição, sem viés). */
export function inteiroAleatorio(max: number): number {
  if (!Number.isInteger(max) || max <= 0 || max > 0x100000000) throw new RangeError("max inválido");
  const limite = Math.floor(0x100000000 / max) * max;
  const buf = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buf);
    if (buf[0] < limite) return buf[0] % max;
  }
}

function sortear(conjunto: string): string {
  return conjunto[inteiroAleatorio(conjunto.length)];
}

/**
 * Senha provisória forte: TAMANHO_SENHA caracteres, ao menos 1 maiúscula, 1 minúscula,
 * 1 dígito e 1 símbolo (atende também à opção mais exigente de "Password Requirements"
 * do Supabase), embaralhada com Fisher-Yates.
 */
export function gerarSenhaProvisoria(tamanho = TAMANHO_SENHA): string {
  if (tamanho < 12) throw new RangeError("A senha provisória deve ter ao menos 12 caracteres.");
  const todos = MAIUSCULAS + MINUSCULAS + DIGITOS + SIMBOLOS;
  const chars = [sortear(MAIUSCULAS), sortear(MINUSCULAS), sortear(DIGITOS), sortear(SIMBOLOS)];
  while (chars.length < tamanho) chars.push(sortear(todos));
  for (let i = chars.length - 1; i > 0; i--) {
    const j = inteiroAleatorio(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

// ----------------------------------------------------------------------------- CORS
/** "https://a.github.io, http://localhost:5173/" -> ["https://a.github.io","http://localhost:5173"] */
export function lerOrigens(valor: string | undefined | null): string[] {
  if (!valor) return [];
  return valor
    .split(",")
    .map((o) => o.trim().replace(/\/+$/, ""))
    .filter((o) => /^https?:\/\/[^\s/]+$/i.test(o) && o !== "*")
    .map((o) => o.toLowerCase());
}

export function origemPermitida(origem: string | null, permitidas: string[]): boolean {
  return origem !== null && permitidas.includes(origem.toLowerCase());
}

/** Cabeçalhos CORS só para origem permitida (nunca "*"). */
export function cabecalhosCors(origem: string | null, permitidas: string[]): Record<string, string> {
  if (!origemPermitida(origem, permitidas)) return { Vary: "Origin" };
  return {
    "Access-Control-Allow-Origin": origem as string,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

// ----------------------------------------------------------------------------- validação
function texto(v: unknown): string | null {
  return typeof v === "string" ? v : null;
}

function opcional(v: unknown): unknown {
  return v === undefined || v === null || (typeof v === "string" && v.trim() === "") ? null : v;
}

export function validarNome(v: unknown): Validacao<string> {
  const s = texto(v);
  if (s === null) return { ok: false, erro: "Informe o nome." };
  const nome = s.trim().replace(/\s+/g, " ");
  if (CONTROLE_RE.test(nome)) return { ok: false, erro: "O nome contém caracteres inválidos." };
  if (nome.length < 3 || nome.length > 120) return { ok: false, erro: "O nome deve ter de 3 a 120 caracteres." };
  return { ok: true, valor: nome };
}

export function validarEmail(v: unknown): Validacao<string> {
  const s = texto(v);
  if (s === null || s.trim() === "") return { ok: false, erro: "Informe o e-mail." };
  const email = s.trim().toLowerCase();
  const [local] = email.split("@");
  if (email.length > 254 || local.length > 64 || CONTROLE_RE.test(email) || !EMAIL_RE.test(email) || email.includes("..")) {
    return { ok: false, erro: "E-mail inválido." };
  }
  return { ok: true, valor: email };
}

export function validarTelefone(v: unknown): Validacao<string | null> {
  const o = opcional(v);
  if (o === null) return { ok: true, valor: null };
  if (typeof o !== "string" && typeof o !== "number") return { ok: false, erro: "Telefone inválido." };
  const bruto = String(o);
  if (bruto.length > 30 || !/^[0-9\s()+.-]+$/.test(bruto)) {
    return { ok: false, erro: "Telefone inválido: informe DDD + número (10 ou 11 dígitos)." };
  }
  const digitos = bruto.replace(/\D/g, "");
  if (!/^[0-9]{10,11}$/.test(digitos)) {
    return { ok: false, erro: "Telefone inválido: informe DDD + número (10 ou 11 dígitos)." };
  }
  return { ok: true, valor: digitos };
}

export function validarUsuario(v: unknown): Validacao<string | null> {
  const o = opcional(v);
  if (o === null) return { ok: true, valor: null };
  if (typeof o !== "string") return { ok: false, erro: "Nome de usuário inválido." };
  const u = o.trim().toLowerCase();
  if (!USUARIO_RE.test(u)) {
    return {
      ok: false,
      erro: "Nome de usuário inválido: use de 3 a 30 caracteres (letras minúsculas, números, ponto ou sublinhado).",
    };
  }
  return { ok: true, valor: u };
}

export function validarUuid(v: unknown, campo: string): Validacao<string> {
  const s = texto(v);
  if (s === null || !UUID_RE.test(s.trim())) return { ok: false, erro: `${campo} inválido.` };
  return { ok: true, valor: s.trim().toLowerCase() };
}

const CAMPOS: Record<string, readonly string[]> = {
  criar: ["acao", "nome", "email", "telefone", "usuario", "papel", "cras_id"],
  redefinir_senha: ["acao", "user_id"],
};

/** Valida o corpo JSON inteiro. Não ecoa valores recebidos nas mensagens. */
export function validarPedido(corpo: unknown): Validacao<Pedido> {
  if (typeof corpo !== "object" || corpo === null || Array.isArray(corpo)) {
    return { ok: false, erro: MSG.json };
  }
  const c = corpo as Record<string, unknown>;
  const acao = c.acao;
  if (acao !== "criar" && acao !== "redefinir_senha") {
    return { ok: false, erro: 'Ação inválida: use "criar" ou "redefinir_senha".' };
  }
  const extras = Object.keys(c).filter((k) => !CAMPOS[acao].includes(k));
  if (extras.length > 0) return { ok: false, erro: "A requisição contém campos não permitidos." };

  if (acao === "redefinir_senha") {
    const id = validarUuid(c.user_id, "Identificador do usuário");
    return id.ok ? { ok: true, valor: { acao, user_id: id.valor } } : id;
  }

  const nome = validarNome(c.nome);
  if (!nome.ok) return nome;
  const email = validarEmail(c.email);
  if (!email.ok) return email;
  const telefone = validarTelefone(c.telefone);
  if (!telefone.ok) return telefone;
  const usuario = validarUsuario(c.usuario);
  if (!usuario.ok) return usuario;
  if (typeof c.papel !== "string" || !PAPEIS.includes(c.papel as Papel)) {
    return { ok: false, erro: "Papel inválido: use funcionario, coordenador ou admin." };
  }
  const papel = c.papel as Papel;
  let cras: string | null = null;
  if (opcional(c.cras_id) !== null) {
    const r = validarUuid(c.cras_id, "CRAS");
    if (!r.ok) return r;
    cras = r.valor;
  }
  if (cras === null && papel !== "admin") return { ok: false, erro: "Informe o CRAS do usuário." };

  return {
    ok: true,
    valor: {
      acao,
      nome: nome.valor,
      email: email.valor,
      telefone: telefone.valor,
      usuario: usuario.valor,
      papel,
      cras_id: cras,
    },
  };
}

/** "Bearer <jwt>" -> "<jwt>" (ou null). */
export function extrairToken(cabecalho: string | null): string | null {
  if (!cabecalho) return null;
  const m = /^Bearer\s+([A-Za-z0-9._~+/=-]+)$/i.exec(cabecalho.trim());
  return m ? m[1] : null;
}

/** Lê o corpo como texto UTF-8, abortando com 413 ao passar de `max` bytes. */
export async function lerCorpoLimitado(req: Request, max: number): Promise<string> {
  if (!req.body) return "";
  const leitor = req.body.getReader();
  const partes: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await leitor.cancel().catch(() => {});
      throw new ErroHttp(413, MSG.grande);
    }
    partes.push(value);
  }
  const tudo = new Uint8Array(total);
  let pos = 0;
  for (const p of partes) {
    tudo.set(p, pos);
    pos += p.byteLength;
  }
  return new TextDecoder().decode(tudo);
}

// ----------------------------------------------------------------------------- respostas e log
function responder(status: number, corpo: unknown, cors: Record<string, string>): Response {
  return new Response(corpo === null ? null : JSON.stringify(corpo), {
    status,
    headers: {
      ...cors,
      ...(corpo === null ? {} : { "Content-Type": "application/json; charset=utf-8" }),
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/** Log sem dados pessoais: só a etapa e códigos técnicos (nunca mensagem, e-mail, senha ou token). */
function registrarFalha(etapa: string, e: unknown): void {
  const o = (e ?? {}) as { status?: unknown; code?: unknown; name?: unknown };
  console.error(JSON.stringify({
    funcao: "admin-usuarios",
    etapa,
    status: typeof o.status === "number" ? o.status : undefined,
    code: typeof o.code === "string" ? o.code.slice(0, 40) : undefined,
    tipo: typeof o.name === "string" ? o.name.slice(0, 40) : undefined,
  }));
}

/** Erro do PostgREST/RPC -> ErroHttp. P0001/42501 vêm do nosso SQL, com mensagens em português. */
function erroRpc(e: { code?: string; message?: string }, padrao: string): ErroHttp {
  const msg = typeof e.message === "string" && e.message.length <= 300 ? e.message : padrao;
  if (e.code === "P0001") return new ErroHttp(msg === MSG.naoEncontrado ? 404 : 400, msg);
  if (e.code === "42501") return new ErroHttp(403, msg);
  return new ErroHttp(500, padrao);
}

function emailJaExiste(e: { status?: number; code?: string; message?: string }): boolean {
  return e.code === "email_exists" || e.code === "user_already_exists" ||
    /already (been )?registered|already exists/i.test(e.message ?? "");
}

// ----------------------------------------------------------------------------- ações
async function autorizar(admin: SupabaseClient, jwt: string | null): Promise<string> {
  if (!jwt) throw new ErroHttp(401, MSG.sessao);
  const { data, error } = await admin.auth.getUser(jwt);
  if (error || !data?.user?.id) throw new ErroHttp(401, MSG.sessao);
  const uid = data.user.id;
  const { data: perfil, error: e2 } = await admin
    .from("perfis")
    .select("papel, ativo, trocar_senha")
    .eq("id", uid)
    .maybeSingle();
  if (e2) {
    registrarFalha("autorizar.perfil", e2);
    throw new ErroHttp(500, MSG.interno);
  }
  if (!perfil || perfil.papel !== "admin" || perfil.ativo !== true) throw new ErroHttp(403, MSG.somenteAdmin);
  // Admin ainda com senha provisória: quem o cadastrou conhece essa senha; não gerencia
  // usuários antes da primeira troca (o banco confere de novo em _admin_usuario_exige_autor).
  if (perfil.trocar_senha === true) throw new ErroHttp(403, MSG.trocarSenha);
  return uid;
}

async function criar(admin: SupabaseClient, autor: string, p: PedidoCriar): Promise<Record<string, unknown>> {
  // Pré-verificações (mensagens amigáveis; o banco confere de novo na RPC)
  if (p.cras_id) {
    const { data: cras, error } = await admin.from("cras").select("id, ativo").eq("id", p.cras_id).maybeSingle();
    if (error) {
      registrarFalha("criar.cras", error);
      throw new ErroHttp(500, MSG.interno);
    }
    if (!cras || cras.ativo !== true) throw new ErroHttp(400, "CRAS inexistente ou inativo.");
  }
  const { data: mesmoEmail, error: eEmail } = await admin.from("perfis").select("id").eq("email", p.email).limit(1);
  if (eEmail) {
    registrarFalha("criar.email", eEmail);
    throw new ErroHttp(500, MSG.interno);
  }
  if (mesmoEmail && mesmoEmail.length > 0) throw new ErroHttp(409, MSG.emailExiste);
  if (p.usuario) {
    const { data: mesmoUsuario, error: eUsu } = await admin.from("perfis").select("id").eq("usuario", p.usuario).limit(1);
    if (eUsu) {
      registrarFalha("criar.usuario", eUsu);
      throw new ErroHttp(500, MSG.interno);
    }
    if (mesmoUsuario && mesmoUsuario.length > 0) throw new ErroHttp(409, MSG.usuarioExiste);
  }

  const senha = gerarSenhaProvisoria();
  const metadata: Record<string, string> = { nome: p.nome };
  if (p.usuario) metadata.usuario = p.usuario;
  const { data: criado, error: eCriar } = await admin.auth.admin.createUser({
    email: p.email,
    password: senha,
    email_confirm: true,
    user_metadata: metadata,
  });
  if (eCriar || !criado?.user?.id) {
    if (eCriar && emailJaExiste(eCriar)) throw new ErroHttp(409, MSG.emailExiste);
    registrarFalha("criar.auth", eCriar);
    if (eCriar && (eCriar as { code?: string }).code === "weak_password") {
      throw new ErroHttp(500, "A senha provisória não atende às regras de senha do projeto. Avise o suporte.");
    }
    throw new ErroHttp(500, MSG.interno);
  }
  const id = criado.user.id;

  const { error: eRpc } = await admin.rpc("admin_usuario_concluir_cadastro", {
    p_autor: autor,
    p_alvo: id,
    p_nome: p.nome,
    p_telefone: p.telefone,
    p_usuario: p.usuario,
    p_papel: p.papel,
    p_cras: p.cras_id,
  });
  if (eRpc) {
    registrarFalha("criar.perfil", eRpc);
    // Desfaz: apaga o usuário recém-criado (o perfil sai junto, em cascata).
    const { error: eDel } = await admin.auth.admin.deleteUser(id);
    if (eDel) {
      registrarFalha("criar.desfazer", eDel);
      throw new ErroHttp(
        500,
        "Não foi possível concluir o cadastro e o usuário incompleto não pôde ser removido. " +
          "Remova-o em Authentication → Users no painel do Supabase e tente novamente.",
      );
    }
    const traduzido = erroRpc(eRpc, MSG.interno);
    if (traduzido.message === MSG.usuarioExiste) throw new ErroHttp(409, MSG.usuarioExiste);
    throw traduzido;
  }
  return { id, senha_provisoria: senha };
}

async function redefinir(admin: SupabaseClient, autor: string, p: PedidoRedefinir): Promise<Record<string, unknown>> {
  if (p.user_id === autor) throw new ErroHttp(400, MSG.proprio);
  const { data: perfil, error } = await admin.from("perfis").select("id, ativo").eq("id", p.user_id).maybeSingle();
  if (error) {
    registrarFalha("redefinir.perfil", error);
    throw new ErroHttp(500, MSG.interno);
  }
  if (!perfil) throw new ErroHttp(404, MSG.naoEncontrado);
  if (perfil.ativo !== true) throw new ErroHttp(409, MSG.inativo);

  const senha = gerarSenhaProvisoria();
  // A troca de senha pela API admin do Auth também encerra as sessões do usuário;
  // a RPC abaixo apaga sessões e refresh tokens de novo, como reforço.
  const { error: eSenha } = await admin.auth.admin.updateUserById(p.user_id, { password: senha });
  if (eSenha) {
    registrarFalha("redefinir.auth", eSenha);
    if ((eSenha as { status?: number }).status === 404) throw new ErroHttp(404, MSG.naoEncontrado);
    throw new ErroHttp(500, MSG.interno);
  }

  const { data: sessoes, error: eRpc } = await admin.rpc("admin_usuario_concluir_redefinicao", {
    p_autor: autor,
    p_alvo: p.user_id,
  });
  if (eRpc) {
    registrarFalha("redefinir.concluir", eRpc);
    const t = erroRpc(eRpc, MSG.interno);
    throw new ErroHttp(
      t.status,
      `A senha foi alterada, mas o registro não foi concluído: ${t.message} Gere uma nova senha provisória novamente.`,
    );
  }
  return { senha_provisoria: senha, sessoes_encerradas: typeof sessoes === "number" && sessoes >= 0 };
}

// ----------------------------------------------------------------------------- handler
export interface Ambiente {
  url?: string;
  chaveServico?: string;
  origens?: string;
}

export function criarHandler(amb: () => Ambiente, fabrica = createClient) {
  return async (req: Request): Promise<Response> => {
    const { url, chaveServico, origens } = amb();
    const permitidas = lerOrigens(origens);
    const origem = req.headers.get("Origin");
    const cors = cabecalhosCors(origem, permitidas);

    try {
      if (permitidas.length === 0 || !url || !chaveServico) {
        registrarFalha("configuracao", { code: permitidas.length === 0 ? "sem_site_origins" : "sem_supabase_env" });
        throw new ErroHttp(500, permitidas.length === 0 ? MSG.config : MSG.interno);
      }
      // Navegador com origem fora da lista: recusa (sem cabeçalhos CORS).
      if (origem !== null && !origemPermitida(origem, permitidas)) throw new ErroHttp(403, MSG.origem);
      if (req.method === "OPTIONS") return responder(204, null, cors);
      if (req.method !== "POST") throw new ErroHttp(405, MSG.metodo);

      const tamanho = Number(req.headers.get("Content-Length") ?? "0");
      if (tamanho > TAMANHO_MAXIMO_CORPO) throw new ErroHttp(413, MSG.grande);
      // Lê no máximo TAMANHO_MAXIMO_CORPO bytes mesmo sem Content-Length (chunked):
      // não acumula em memória um corpo grande enviado por quem nem é admin.
      const bruto = await lerCorpoLimitado(req, TAMANHO_MAXIMO_CORPO);
      let corpo: unknown;
      try {
        corpo = JSON.parse(bruto);
      } catch {
        throw new ErroHttp(400, MSG.json);
      }

      const admin = fabrica(url, chaveServico, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      });
      // Autoriza ANTES de validar: quem não é admin não recebe detalhes de validação.
      const autor = await autorizar(admin, extrairToken(req.headers.get("Authorization")));

      const v = validarPedido(corpo);
      if (!v.ok) throw new ErroHttp(400, v.erro);

      const resultado = v.valor.acao === "criar"
        ? await criar(admin, autor, v.valor)
        : await redefinir(admin, autor, v.valor);
      return responder(200, resultado, cors);
    } catch (e) {
      if (e instanceof ErroHttp) {
        if (e.status === 405) return responder(405, { erro: e.message }, { ...cors, Allow: "POST, OPTIONS" });
        return responder(e.status, { erro: e.message }, cors);
      }
      registrarFalha("inesperado", e);
      return responder(500, { erro: MSG.interno }, cors);
    }
  };
}

export const handler = criarHandler(() => ({
  url: Deno.env.get("SUPABASE_URL"),
  chaveServico: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
  origens: Deno.env.get("SITE_ORIGINS"),
}));

Deno.serve(handler);
