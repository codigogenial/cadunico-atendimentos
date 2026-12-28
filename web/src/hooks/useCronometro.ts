import { useCallback, useEffect, useRef, useState } from 'react';
import {
  chaveCronometro,
  dadosTempo,
  decorridoSegundos,
  desserializar,
  iniciar as iniciarEstado,
  irrecuperavel,
  normalizar,
  pausar as pausarEstado,
  proximoLimite,
  serializar,
  situacao,
  validarCronometro,
  zerar as zerarEstado,
  type EstadoCronometro,
  type SituacaoCronometro,
} from '../lib/cronometro';
import { formatarData } from '../lib/datas';

function ler(chave: string | null): EstadoCronometro {
  if (!chave) return zerarEstado();
  try {
    return desserializar(window.localStorage.getItem(chave));
  } catch {
    return zerarEstado();
  }
}

function gravar(chave: string | null, e: EstadoCronometro) {
  if (!chave) return;
  try {
    if (e.inicioEm) window.localStorage.setItem(chave, serializar(e));
    else window.localStorage.removeItem(chave);
  } catch {
    /* armazenamento indisponível (modo privado): segue só em memória */
  }
}

function avisoDescarte(dia: string | undefined): string {
  return `O cronômetro ${dia ? `iniciado em ${formatarData(dia)} ` : ''}era de outro dia e foi descartado. Aperte ▶ Iniciar para marcar o tempo deste atendimento.`;
}

/** Lê o estado salvo e já o normaliza (descarte de outro dia + pausas automáticas). */
function carregar(chave: string | null, persistir: boolean): { estado: EstadoCronometro; aviso: string | null } {
  const lido = ler(chave);
  const r = normalizar(lido, Date.now());
  if (persistir && r.estado !== lido) gravar(chave, r.estado);
  return { estado: r.estado, aviso: r.descartado ? avisoDescarte(r.diaDescartado) : null };
}

export interface Cronometro {
  estado: EstadoCronometro;
  situacao: SituacaoCronometro;
  segundos: number;
  /** Aviso de descarte (cronômetro de outro dia / inválido), ou null. */
  aviso: string | null;
  iniciar: () => void;
  pausar: () => void;
  /** Zera após salvar com sucesso (não há botão Zerar na tela). */
  zerar: () => void;
  /** "Descartar este tempo" (P15): só tem efeito com o cronômetro pausado; zera estado e localStorage. */
  descartar: () => void;
  /** Mensagem de erro para salvar, ou null se ok (calculada no instante da chamada). */
  validar: () => string | null;
  /** inicio_em/duracao_segundos calculados no instante da chamada. */
  dados: () => { inicio_em: string; duracao_segundos: number };
}

/**
 * Cronômetro persistido no localStorage por usuário (sobrevive a recarregar a página e
 * sincroniza entre abas). O intervalo serve só para redesenhar; o tempo vem de timestamps.
 * v3: pausa sozinho às 11:30 e às 17:00 (Fortaleza) — por um setTimeout agendado para o próximo
 * limite e por checagens a cada segundo e ao voltar para a aba (cobre aba suspensa/fechada).
 */
export function useCronometro(usuarioId: string | null | undefined): Cronometro {
  const chave = usuarioId ? chaveCronometro(usuarioId) : null;
  const [inicial] = useState(() => carregar(chave, false));
  const [estado, setEstadoBruto] = useState<EstadoCronometro>(inicial.estado);
  const [aviso, setAviso] = useState<string | null>(inicial.aviso);
  const [agora, setAgora] = useState(() => Date.now());
  const estadoRef = useRef(estado);
  const chaveCarregada = useRef(chave);

  const definir = useCallback((e: EstadoCronometro) => {
    estadoRef.current = e;
    setEstadoBruto(e);
  }, []);

  // Persiste o estado normalizado da carga inicial (fora do render).
  useEffect(() => {
    if (chaveCarregada.current === chave) gravar(chave, estadoRef.current);
  }, []);

  // Troca de usuário: recarrega o estado da nova chave.
  useEffect(() => {
    if (chaveCarregada.current === chave) return;
    chaveCarregada.current = chave;
    const c = carregar(chave, true);
    definir(c.estado);
    setAviso(c.aviso);
  }, [chave, definir]);

  /** Reaplica descarte/pausa automática no instante atual. */
  const verificar = useCallback(() => {
    const atual = estadoRef.current;
    const r = normalizar(atual, Date.now());
    if (r.estado !== atual) {
      gravar(chave, r.estado);
      definir(r.estado);
    }
    if (r.descartado) setAviso(avisoDescarte(r.diaDescartado));
    setAgora(Date.now());
    return r.estado;
  }, [chave, definir]);

  // Outra aba alterou o cronômetro.
  useEffect(() => {
    if (!chave) return;
    const aoMudar = (ev: StorageEvent) => {
      if (ev.key !== chave) return;
      definir(normalizar(desserializar(ev.newValue), Date.now()).estado);
    };
    window.addEventListener('storage', aoMudar);
    return () => window.removeEventListener('storage', aoMudar);
  }, [chave, definir]);

  // Voltou para a aba (ou o aparelho acordou): recalcula pelos timestamps.
  useEffect(() => {
    const aoVoltar = () => {
      if (document.visibilityState !== 'hidden') verificar();
    };
    document.addEventListener('visibilitychange', aoVoltar);
    window.addEventListener('focus', aoVoltar);
    return () => {
      document.removeEventListener('visibilitychange', aoVoltar);
      window.removeEventListener('focus', aoVoltar);
    };
  }, [verificar]);

  const rodandoDesde = estado.rodandoDesde;
  useEffect(() => {
    setAgora(Date.now());
    if (rodandoDesde === null) return;
    const intervalo = window.setInterval(verificar, 1000);
    // Timer exato para o próximo horário-limite (11:30 / 17:00 de Fortaleza).
    const espera = Math.max(0, proximoLimite(Math.max(rodandoDesde, Date.now())).em - Date.now()) + 50;
    const limite = window.setTimeout(verificar, Math.min(espera, 2_147_000_000));
    return () => {
      window.clearInterval(intervalo);
      window.clearTimeout(limite);
    };
  }, [rodandoDesde, verificar]);

  const atualizar = useCallback(
    (f: (e: EstadoCronometro) => EstadoCronometro) => {
      const base = normalizar(estadoRef.current, Date.now()).estado;
      const novo = f(base);
      gravar(chave, novo);
      definir(novo);
      setAgora(Date.now());
    },
    [chave, definir],
  );

  // `agora` só força o redesenho; o valor vem do relógio atual, já com a pausa automática aplicada.
  const instante = Math.max(agora, Date.now());
  const efetivo = normalizar(estado, instante).estado;

  return {
    estado: efetivo,
    situacao: situacao(efetivo),
    segundos: decorridoSegundos(efetivo, instante),
    aviso,
    iniciar: () => {
      setAviso(null);
      atualizar((e) => iniciarEstado(e, Date.now()));
    },
    pausar: () => atualizar((e) => pausarEstado(e, Date.now())),
    zerar: () => {
      setAviso(null);
      atualizar(() => zerarEstado());
    },
    descartar: () => {
      if (situacao(normalizar(estadoRef.current, Date.now()).estado) !== 'pausado') return;
      setAviso(null);
      atualizar(() => zerarEstado());
    },
    validar: () => {
      const atual = verificar();
      const t = Date.now();
      const erro = validarCronometro(atual, t);
      // Sem botão Zerar: um cronômetro que o servidor recusaria é reiniciado aqui.
      if (erro && irrecuperavel(atual, t)) {
        gravar(chave, zerarEstado());
        definir(zerarEstado());
      }
      return erro;
    },
    dados: () => dadosTempo(normalizar(estadoRef.current, Date.now()).estado, Date.now()),
  };
}
