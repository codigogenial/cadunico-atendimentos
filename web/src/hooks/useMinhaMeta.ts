import { useEffect, useState } from 'react';
import { buscarDesempenhoMetas } from '../lib/dadosGestao';
import { listarTipos } from '../lib/dados';
import { EVENTO_ATENDIMENTO_SALVO } from '../lib/resumoHoje';
import { hojeISO } from '../lib/datas';
import { ehMetaGeral, inicioDoMes, metaDiariaAjustada, numero } from '../lib/gestao';
import type { LinhaDesempenhoMeta } from '../lib/types';

export interface MinhaMeta {
  carregado: boolean;
  /** Linhas de public.desempenho_metas do mês corrente, de 1º até hoje (vazio = sem metas). */
  linhas: LinhaDesempenhoMeta[];
  /** Meta diária de atendimentos (todos os tipos), já considerando feriados; null se não houver. */
  diariaAtendimentos: number | null;
  /** Nomes dos tipos (só carregados se houver meta por tipo). */
  nomesTipos: Map<number, string>;
}

const VAZIA: MinhaMeta = { carregado: false, linhas: [], diariaAtendimentos: null, nomesTipos: new Map() };

/**
 * Metas do usuário logado no mês corrente via public.desempenho_metas (fonte única da v5: meta ajustada
 * por feriados e ausências, realizado, projeção e status). Atualiza ao salvar um atendimento.
 * Falhas (ex.: v5 ainda não aplicada no banco) deixam o cartão oculto, sem quebrar a tela.
 */
export function useMinhaMeta(uid: string | null | undefined): MinhaMeta {
  const [estado, setEstado] = useState<MinhaMeta>(VAZIA);
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    const aoSalvar = () => setVersao((v) => v + 1);
    window.addEventListener(EVENTO_ATENDIMENTO_SALVO, aoSalvar);
    return () => window.removeEventListener(EVENTO_ATENDIMENTO_SALVO, aoSalvar);
  }, []);

  useEffect(() => {
    if (!uid) return;
    let vivo = true;
    const hoje = hojeISO();
    const mes = inicioDoMes(hoje);
    (async () => {
      const linhas = await buscarDesempenhoMetas({ inicio: mes, fim: hoje, cras: null, funcionario: uid });
      const precisaTipos = linhas.some((l) => l.tipo_id !== null);
      const tipos = precisaTipos ? await listarTipos(true).catch(() => []) : [];
      return { linhas, tipos };
    })()
      .then(({ linhas, tipos }) => {
        if (!vivo) return;
        const geral = linhas.find((l) => l.indicador === 'atendimentos' && ehMetaGeral(l));
        const diaria = geral && numero(geral.dias_disponiveis_mes) > 0 ? metaDiariaAjustada(geral) : 0;
        setEstado({
          carregado: true,
          linhas,
          diariaAtendimentos: diaria > 0 ? Math.round(diaria * 10) / 10 : null,
          nomesTipos: new Map(tipos.map((t) => [t.id, t.descricao])),
        });
      })
      .catch(() => vivo && setEstado({ ...VAZIA, carregado: true }));
    return () => {
      vivo = false;
    };
  }, [uid, versao]);

  return estado;
}
