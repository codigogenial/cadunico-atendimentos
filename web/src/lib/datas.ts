function doisDigitos(n: number): string {
  return String(n).padStart(2, '0');
}

/** Data local (fuso do navegador) no formato ISO AAAA-MM-DD. */
export function hojeISO(agora: Date = new Date()): string {
  return `${agora.getFullYear()}-${doisDigitos(agora.getMonth() + 1)}-${doisDigitos(agora.getDate())}`;
}

export function inicioMesISO(agora: Date = new Date()): string {
  return `${agora.getFullYear()}-${doisDigitos(agora.getMonth() + 1)}-01`;
}

export function fimMesISO(agora: Date = new Date()): string {
  const ultimo = new Date(agora.getFullYear(), agora.getMonth() + 1, 0);
  return hojeISO(ultimo);
}

/** true se ano/mês/dia formam uma data real do calendário (considera bissextos). */
export function dataReal(ano: number, mes: number, dia: number): boolean {
  if (!Number.isInteger(ano) || !Number.isInteger(mes) || !Number.isInteger(dia)) return false;
  if (ano < 1900 || ano > 2999 || mes < 1 || mes > 12 || dia < 1) return false;
  const diasNoMes = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
  return dia <= diasNoMes;
}

/** true se a string é uma data ISO AAAA-MM-DD válida do calendário. */
export function isoValida(iso: string | null | undefined): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? '');
  return !!m && dataReal(Number(m[1]), Number(m[2]), Number(m[3]));
}

/** 'AAAA-MM-DD' → 'DD/MM/AAAA'. Retorna '' para valores vazios ou inválidos. */
export function isoParaBR(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? '');
  if (!m || !dataReal(Number(m[1]), Number(m[2]), Number(m[3]))) return '';
  return `${m[3]}/${m[2]}/${m[1]}`;
}

/** 'DD/MM/AAAA' → 'AAAA-MM-DD'. Retorna null se incompleta ou se não for uma data real. */
export function brParaISO(br: string | null | undefined): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec((br ?? '').trim());
  if (!m) return null;
  const [dia, mes, ano] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return dataReal(ano, mes, dia) ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

/**
 * Máscara de digitação dd/mm/aaaa: mantém só dígitos (máx. 8) e insere as barras.
 * Um valor colado no formato ISO (AAAA-MM-DD) é convertido.
 */
export function mascararDataBR(texto: string): string {
  const iso = /^\s*(\d{4})-(\d{2})-(\d{2})/.exec(texto);
  if (!iso && texto.includes('/')) {
    // Edição no meio do texto (ex.: apagar o dia de "28/12/2026" para digitar outro): se as
    // barras que já existem bastam para a quantidade de dígitos, mantém cada parte no lugar
    // em vez de deslocar os dígitos (que transformava "/12/2026" em "12/20/26").
    const qtd = texto.replace(/\D+/g, '').length;
    const barrasEsperadas = qtd > 4 ? 2 : qtd > 2 ? 1 : 0;
    const partes = texto.split('/');
    if (partes.length - 1 >= barrasEsperadas) {
      const so = (s: string, n: number) => s.replace(/\D+/g, '').slice(0, n);
      const dia = so(partes[0], 2);
      const mes = so(partes[1], 2);
      if (partes.length === 2) return `${dia}/${mes}`;
      return `${dia}/${mes}/${so(partes.slice(2).join(''), 4)}`;
    }
  }
  const digitos = iso ? `${iso[3]}${iso[2]}${iso[1]}` : texto.replace(/\D+/g, '').slice(0, 8);
  if (digitos.length <= 2) return digitos;
  if (digitos.length <= 4) return `${digitos.slice(0, 2)}/${digitos.slice(2)}`;
  return `${digitos.slice(0, 2)}/${digitos.slice(2, 4)}/${digitos.slice(4)}`;
}

/**
 * 'AAAA-MM-DD' → 'DD/MM/AAAA' (data pura: sem conversão de fuso). Timestamp com hora (ex.: created_at
 * '2026-12-29T01:00:00+00:00') vira a data no fuso LOCAL, como em formatarDataHora — recortar os 10
 * primeiros caracteres mostraria o dia seguinte para registros feitos depois das 21h em Fortaleza.
 * Formato desconhecido volta como veio.
 */
export function formatarData(iso: string | null | undefined): string {
  if (!iso) return '';
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(iso)) {
    const d = paraDate(iso);
    if (d) return `${doisDigitos(d.getDate())}/${doisDigitos(d.getMonth() + 1)}/${d.getFullYear()}`;
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

function paraDate(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Timestamp → 'DD/MM/AAAA HH:mm' no fuso local, relógio 24h (independe do idioma do navegador). */
export function formatarDataHora(iso: string | null | undefined): string {
  const d = paraDate(iso);
  if (!d) return '';
  return `${doisDigitos(d.getDate())}/${doisDigitos(d.getMonth() + 1)}/${d.getFullYear()} ${doisDigitos(d.getHours())}:${doisDigitos(d.getMinutes())}`;
}

/** Timestamp → 'DD/MM/AAAA HH:mm:ss' no fuso local, relógio 24h. */
export function formatarDataHoraSegundos(iso: string | null | undefined): string {
  const d = paraDate(iso);
  if (!d) return '';
  return `${formatarDataHora(iso)}:${doisDigitos(d.getSeconds())}`;
}

/** Timestamp → 'HH:mm' no fuso local, relógio 24h. */
export function formatarHora(iso: string | null | undefined): string {
  const d = paraDate(iso);
  if (!d) return '';
  return `${doisDigitos(d.getHours())}:${doisDigitos(d.getMinutes())}`;
}

/**
 * Espelha a regra do banco para não-admin: pode editar se a data do atendimento é hoje
 * OU se ele foi registrado hoje (lançamento de atendimento esquecido com data anterior).
 * (v1 — na v2 só o admin edita; mantida para compatibilidade/testes.)
 */
export function editavelHoje(a: { data: string; created_at?: string | null }, agora: Date = new Date()): boolean {
  const hoje = hojeISO(agora);
  if (a.data === hoje) return true;
  if (!a.created_at) return false;
  const criado = new Date(a.created_at);
  return !Number.isNaN(criado.getTime()) && hojeISO(criado) === hoje;
}
