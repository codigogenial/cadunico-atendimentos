import { supabase } from './supabase';

/** Bucket privado do Supabase Storage (ARQUITETURA.md 9.3). */
export const BUCKET_AVATARES = 'avatares';
export const TIPOS_IMAGEM_ACEITOS = ['image/jpeg', 'image/png', 'image/webp'] as const;
/** Tamanho máximo do arquivo escolhido (antes da redução). */
export const TAMANHO_MAXIMO_ENTRADA = 5 * 1024 * 1024;
/** Limite do bucket (o arquivo final de 256×256 fica bem abaixo disso). */
export const TAMANHO_MAXIMO_BUCKET = 1024 * 1024;
export const LADO_AVATAR = 256;
export const QUALIDADE_JPEG = 0.85;
/** Validade das URLs assinadas (s) e margem para renovar antes de expirar (ms). */
const VALIDADE_URL_S = 3600;
const MARGEM_RENOVACAO_MS = 5 * 60_000;

export function caminhoAvatar(uid: string): string {
  return `${uid}/avatar.jpg`;
}

/** Valida o arquivo escolhido. Retorna a mensagem de erro ou null. */
export function validarArquivoImagem(arquivo: { type: string; size: number }): string | null {
  if (!(TIPOS_IMAGEM_ACEITOS as readonly string[]).includes(arquivo.type))
    return 'Formato não aceito. Escolha uma foto JPG, PNG ou WEBP.';
  if (arquivo.size > TAMANHO_MAXIMO_ENTRADA) return 'A foto é muito grande (máximo 5 MB).';
  if (arquivo.size === 0) return 'O arquivo está vazio.';
  return null;
}

/** Recorte quadrado central (coordenadas na imagem de origem). */
export function recorteCentral(largura: number, altura: number): { sx: number; sy: number; lado: number } {
  const lado = Math.min(largura, altura);
  return { sx: Math.floor((largura - lado) / 2), sy: Math.floor((altura - lado) / 2), lado };
}

/**
 * Recorta a foto em quadrado central e reduz para 256×256 JPEG no navegador
 * (createImageBitmap + canvas). Remove metadados (EXIF/GPS) por reencodar a imagem.
 */
export async function prepararAvatar(arquivo: File): Promise<Blob> {
  const erro = validarArquivoImagem(arquivo);
  if (erro) throw new Error(erro);
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(arquivo);
  } catch {
    throw new Error('Não foi possível ler a imagem. Escolha outra foto.');
  }
  try {
    const { sx, sy, lado } = recorteCentral(bitmap.width, bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = LADO_AVATAR;
    canvas.height = LADO_AVATAR;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Seu navegador não conseguiu processar a imagem.');
    ctx.fillStyle = '#ffffff'; // PNG/WEBP com transparência → fundo branco no JPEG
    ctx.fillRect(0, 0, LADO_AVATAR, LADO_AVATAR);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, sx, sy, lado, lado, 0, 0, LADO_AVATAR, LADO_AVATAR);
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', QUALIDADE_JPEG));
    if (!blob) throw new Error('Seu navegador não conseguiu processar a imagem.');
    if (blob.size > TAMANHO_MAXIMO_BUCKET) throw new Error('A foto ficou grande demais depois de reduzida. Escolha outra.');
    return blob;
  } finally {
    bitmap.close?.();
  }
}

// ---------------------------------------------------------------------------
// URLs assinadas com cache em memória (por caminho)
// ---------------------------------------------------------------------------

const cache = new Map<string, { url: string; expira: number }>();
const pendentes = new Map<string, Promise<string | null>>();

/** Esquece a URL de um caminho (após trocar ou remover a foto, ou erro ao carregar). */
export function invalidarAvatar(path: string | null | undefined): void {
  if (!path) return;
  cache.delete(path);
  pendentes.delete(path);
}

/** Só para testes. */
export function limparCacheAvatares(): void {
  cache.clear();
  pendentes.clear();
}

/** URL assinada (~1 h) da foto; null se não houver ou se falhar (o Avatar mostra as iniciais). */
export function urlAvatar(path: string | null | undefined): Promise<string | null> {
  if (!path) return Promise.resolve(null);
  const c = cache.get(path);
  if (c && c.expira - Date.now() > MARGEM_RENOVACAO_MS) return Promise.resolve(c.url);
  const emAndamento = pendentes.get(path);
  if (emAndamento) return emAndamento;
  const p = supabase.storage
    .from(BUCKET_AVATARES)
    .createSignedUrl(path, VALIDADE_URL_S)
    .then(({ data, error }) => {
      if (error || !data?.signedUrl) return null;
      cache.set(path, { url: data.signedUrl, expira: Date.now() + VALIDADE_URL_S * 1000 });
      return data.signedUrl;
    })
    .catch(() => null)
    .finally(() => pendentes.delete(path));
  pendentes.set(path, p);
  return p;
}

/** Evento para os Avatares abertos recarregarem quando a foto de alguém muda. */
export const EVENTO_AVATAR = 'apontamento:avatar-alterado';

/** Envia a foto já reduzida e grava o caminho no perfil. Retorna o caminho. */
export async function enviarAvatar(uid: string, blob: Blob): Promise<string> {
  const path = caminhoAvatar(uid);
  const { error } = await supabase.storage
    .from(BUCKET_AVATARES)
    .upload(path, blob, { upsert: true, contentType: 'image/jpeg', cacheControl: '3600' });
  if (error) throw error;
  const { error: e2 } = await supabase.from('perfis').update({ avatar_path: path }).eq('id', uid);
  if (e2) throw e2;
  invalidarAvatar(path);
  window.dispatchEvent(new CustomEvent(EVENTO_AVATAR, { detail: path }));
  return path;
}

/** Remove a foto do Storage e zera avatar_path. */
export async function removerAvatar(uid: string, path: string | null | undefined): Promise<void> {
  // Só apaga dentro da pasta do próprio usuário (o Storage também impõe isso por política).
  const alvo = path && path.startsWith(`${uid}/`) ? path : caminhoAvatar(uid);
  const { error } = await supabase.storage.from(BUCKET_AVATARES).remove([alvo]);
  if (error) throw error;
  const { error: e2 } = await supabase.from('perfis').update({ avatar_path: null }).eq('id', uid);
  if (e2) throw e2;
  invalidarAvatar(alvo);
  window.dispatchEvent(new CustomEvent(EVENTO_AVATAR, { detail: alvo }));
}
