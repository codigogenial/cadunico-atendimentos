import { DURACAO_MAXIMA_SEGUNDOS } from './duracao';

/**
 * Estado do cronômetro do atendimento. Tudo calculado por timestamps (não por ticks):
 * o tempo ativo é `acumuladoMs` + (agora − `rodandoDesde`) enquanto estiver rodando.
 */
export interface EstadoCronometro {
  /** Momento (ISO) do primeiro ▶ Iniciar; null = nunca iniciado. */
  inicioEm: string | null;
  /** Tempo ativo acumulado até a última pausa (ms). */
  acumuladoMs: number;
  /** Epoch (ms) do último ▶ Iniciar/Retomar; null = pausado/parado. */
  rodandoDesde: number | null;
  /** v3: preenchido quando a pausa foi automática (11:30 almoço / 17:00 fim do expediente). */
  motivoPausa?: MotivoPausa | null;
}

export type MotivoPausa = 'almoco' | 'expediente';

export type SituacaoCronometro = 'parado' | 'rodando' | 'pausado';

export const CRONOMETRO_ZERADO: EstadoCronometro = Object.freeze({ inicioEm: null, acumuladoMs: 0, rodandoDesde: null, motivoPausa: null });

const LIMITE_MS = DURACAO_MAXIMA_SEGUNDOS * 1000;

export function situacao(e: EstadoCronometro): SituacaoCronometro {
  if (e.rodandoDesde !== null) return 'rodando';
  return e.inicioEm ? 'pausado' : 'parado';
}

/** ▶ Iniciar (ou Retomar). Guarda `inicioEm` só no primeiro início. */
export function iniciar(e: EstadoCronometro, agora: number): EstadoCronometro {
  if (e.rodandoDesde !== null) return e;
  return { inicioEm: e.inicioEm ?? new Date(agora).toISOString(), acumuladoMs: e.acumuladoMs, rodandoDesde: agora, motivoPausa: null };
}

/** ⏸ Pausar: consolida o trecho ativo em `acumuladoMs`. `motivo` só nas pausas automáticas. */
export function pausar(e: EstadoCronometro, agora: number, motivo: MotivoPausa | null = null): EstadoCronometro {
  if (e.rodandoDesde === null) return e;
  return {
    inicioEm: e.inicioEm,
    acumuladoMs: e.acumuladoMs + Math.max(0, agora - e.rodandoDesde),
    rodandoDesde: null,
    motivoPausa: motivo,
  };
}

// ---------------------------------------------------------------------------
// v3 — pausas automáticas no horário de Fortaleza (UTC−3 fixo, sem horário de verão)
// ---------------------------------------------------------------------------

/** Deslocamento de Fortaleza em relação ao UTC, em minutos (fixo; não depende do fuso do aparelho). */
export const OFFSET_FORTALEZA_MIN = -180;
const OFFSET_MS = OFFSET_FORTALEZA_MIN * 60_000;
const DIA_MS = 86_400_000;

/** Horários-limite (hora local de Fortaleza) em que o cronômetro rodando é pausado sozinho. */
export const LIMITES_AUTOMATICOS: readonly { minutos: number; motivo: MotivoPausa; rotulo: string }[] = [
  { minutos: 11 * 60 + 30, motivo: 'almoco', rotulo: '11:30' },
  { minutos: 17 * 60, motivo: 'expediente', rotulo: '17:00' },
];

/** Data (AAAA-MM-DD) em Fortaleza para um instante (epoch ms). */
export function dataFortaleza(epochMs: number): string {
  return new Date(epochMs + OFFSET_MS).toISOString().slice(0, 10);
}

/** Primeiro horário-limite ESTRITAMENTE depois de `desde` (epoch ms). */
export function proximoLimite(desde: number): { em: number; motivo: MotivoPausa } {
  const meiaNoiteLocal = Math.floor((desde + OFFSET_MS) / DIA_MS) * DIA_MS; // 00:00 de Fortaleza, em "relógio local"
  for (let d = 0; d < 2; d++) {
    for (const l of LIMITES_AUTOMATICOS) {
      const em = meiaNoiteLocal + d * DIA_MS + l.minutos * 60_000 - OFFSET_MS;
      if (em > desde) return { em, motivo: l.motivo };
    }
  }
  /* inalcançável: sempre há um limite nas próximas 48 h */
  return { em: desde + DIA_MS, motivo: 'almoco' };
}

/**
 * Se estava rodando e cruzou um horário-limite (mesmo com a aba fechada/suspensa), conta o tempo
 * ativo só até o limite e passa a "pausado" com o motivo. Retorna o mesmo objeto se nada mudou.
 */
export function aplicarPausaAutomatica(e: EstadoCronometro, agora: number): EstadoCronometro {
  if (e.rodandoDesde === null) return e;
  const limite = proximoLimite(e.rodandoDesde);
  if (agora < limite.em) return e;
  return pausar(e, limite.em, limite.motivo);
}

/** true se o cronômetro foi iniciado num dia (de Fortaleza) diferente do dia de `agora`. */
export function deOutroDia(e: EstadoCronometro, agora: number): boolean {
  if (!e.inicioEm) return false;
  const inicio = Date.parse(e.inicioEm);
  return !Number.isNaN(inicio) && dataFortaleza(inicio) !== dataFortaleza(agora);
}

export interface Normalizado {
  estado: EstadoCronometro;
  /** true quando o cronômetro era de outro dia e foi descartado. */
  descartado: boolean;
  /** Data (ISO) em que o cronômetro descartado havia sido iniciado. */
  diaDescartado?: string;
}

/**
 * Normaliza o estado no instante `agora`: descarta cronômetro de dia anterior (o servidor recusa
 * início com mais de 12 h) e aplica as pausas automáticas. Mesmo objeto se nada mudou.
 */
export function normalizar(e: EstadoCronometro, agora: number): Normalizado {
  if (deOutroDia(e, agora)) {
    return { estado: zerar(), descartado: true, diaDescartado: dataFortaleza(Date.parse(e.inicioEm as string)) };
  }
  return { estado: aplicarPausaAutomatica(e, agora), descartado: false };
}

/** Aviso exibido quando a pausa foi automática. */
export function avisoPausa(motivo: MotivoPausa | null | undefined): string | null {
  if (motivo === 'almoco') return 'Cronômetro pausado automaticamente às 11:30 (almoço). Toque em ▶ para retomar.';
  if (motivo === 'expediente') return 'Cronômetro pausado automaticamente às 17:00 (fim do expediente). Toque em ▶ para retomar.';
  return null;
}

/** true quando o cronômetro não pode mais ser salvo (relógio inválido ou mais de 12 h desde o início). */
export function irrecuperavel(e: EstadoCronometro, agora: number): boolean {
  if (!e.inicioEm) return false;
  const inicio = Date.parse(e.inicioEm);
  if (Number.isNaN(inicio) || inicio > agora + 60_000) return true;
  return decorridoSegundos(e, agora) > DURACAO_MAXIMA_SEGUNDOS || agora - inicio > LIMITE_MS;
}

export function zerar(): EstadoCronometro {
  return { ...CRONOMETRO_ZERADO };
}

/** Tempo ativo em ms (relógio voltando para trás não gera valor negativo). */
export function decorridoMs(e: EstadoCronometro, agora: number): number {
  const trecho = e.rodandoDesde !== null ? Math.max(0, agora - e.rodandoDesde) : 0;
  return e.acumuladoMs + trecho;
}

export function decorridoSegundos(e: EstadoCronometro, agora: number): number {
  return Math.floor(decorridoMs(e, agora) / 1000);
}

/** Valida o cronômetro para salvar. Retorna a mensagem de erro ou null. */
export function validarCronometro(e: EstadoCronometro, agora: number): string | null {
  if (!e.inicioEm) return 'Inicie o cronômetro (▶ Iniciar) para registrar o tempo gasto antes de salvar.';
  const inicio = Date.parse(e.inicioEm);
  if (Number.isNaN(inicio) || inicio > agora + 60_000)
    return 'O horário do cronômetro é inválido (o relógio do aparelho mudou?). O cronômetro foi reiniciado: aperte ▶ Iniciar novamente.';
  const seg = decorridoSegundos(e, agora);
  if (seg < 1) return 'O cronômetro precisa marcar pelo menos 1 segundo antes de salvar.';
  if (seg > DURACAO_MAXIMA_SEGUNDOS || agora - inicio > LIMITE_MS)
    return 'O cronômetro foi iniciado há mais de 12 horas, o limite permitido, e foi reiniciado. Aperte ▶ Iniciar e registre o tempo novamente.';
  return null;
}

/** Dados de tempo enviados em p_dados. Use após validarCronometro retornar null. */
export function dadosTempo(e: EstadoCronometro, agora: number): { inicio_em: string; duracao_segundos: number } {
  return {
    inicio_em: e.inicioEm ?? new Date(agora).toISOString(),
    duracao_segundos: Math.min(DURACAO_MAXIMA_SEGUNDOS, Math.max(1, decorridoSegundos(e, agora))),
  };
}

/** Chave do localStorage por usuário. */
export function chaveCronometro(usuarioId: string): string {
  return `apontamento:cronometro:v1:${usuarioId}`;
}

/** Lê o estado salvo (dado não confiável: valida formato e limites). */
export function desserializar(texto: string | null): EstadoCronometro {
  if (!texto) return zerar();
  try {
    const o = JSON.parse(texto) as Partial<EstadoCronometro>;
    const inicioEm = typeof o.inicioEm === 'string' && !Number.isNaN(Date.parse(o.inicioEm)) ? o.inicioEm : null;
    if (!inicioEm) return zerar();
    const acumuladoMs = typeof o.acumuladoMs === 'number' && Number.isFinite(o.acumuladoMs) && o.acumuladoMs >= 0 ? o.acumuladoMs : 0;
    const rodandoDesde = typeof o.rodandoDesde === 'number' && Number.isFinite(o.rodandoDesde) && o.rodandoDesde > 0 ? o.rodandoDesde : null;
    const motivoPausa = rodandoDesde === null && (o.motivoPausa === 'almoco' || o.motivoPausa === 'expediente') ? o.motivoPausa : null;
    return { inicioEm, acumuladoMs, rodandoDesde, motivoPausa };
  } catch {
    return zerar();
  }
}

export function serializar(e: EstadoCronometro): string {
  return JSON.stringify({ inicioEm: e.inicioEm, acumuladoMs: e.acumuladoMs, rodandoDesde: e.rodandoDesde, motivoPausa: e.motivoPausa ?? null });
}
