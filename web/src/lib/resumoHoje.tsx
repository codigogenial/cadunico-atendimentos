import { createContext, useContext } from 'react';

export interface ResumoHoje {
  quantidade: number;
  segundos: number;
  carregado: boolean;
}

export const ResumoHojeContext = createContext<ResumoHoje>({ quantidade: 0, segundos: 0, carregado: false });

/** Resumo do dia do usuário logado (fornecido pelo Layout). */
export function useResumoHoje(): ResumoHoje {
  return useContext(ResumoHojeContext);
}

/** Disparado quando um atendimento é salvo, para o resumo do dia se atualizar. */
export const EVENTO_ATENDIMENTO_SALVO = 'apontamento:atendimento-salvo';
export function avisarAtendimentoSalvo(): void {
  window.dispatchEvent(new Event(EVENTO_ATENDIMENTO_SALVO));
}
