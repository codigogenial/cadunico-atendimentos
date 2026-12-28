import { useEffect, useState } from 'react';
import { buscarDesempenhoDiario, buscarPorTipo, listarMetas } from '../lib/dadosGestao';
import { listarTipos } from '../lib/dados';
import { EVENTO_ATENDIMENTO_SALVO } from '../lib/resumoHoje';
import { hojeISO } from '../lib/datas';
import { inicioDoMes, progressoDasMetas, type ProgressoMeta } from '../lib/gestao';

export interface MinhaMeta {
  carregado: boolean;
  /** Progresso das metas do mês corrente até hoje (vazio = sem metas). */
  progresso: ProgressoMeta[];
  /** Meta diária de atendimentos (todos os tipos), se houver. */
  diariaAtendimentos: number | null;
  /** Nomes dos tipos (só carregados se houver meta por tipo). */
  nomesTipos: Map<number, string>;
}

const VAZIA: MinhaMeta = { carregado: false, progresso: [], diariaAtendimentos: null, nomesTipos: new Map() };

/**
 * Metas do usuário logado no mês corrente + realizado até hoje. Atualiza ao salvar um atendimento.
 * Falhas (ex.: v4 ainda não aplicada no banco) deixam o cartão oculto, sem quebrar a tela.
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
      const metas = await listarMetas([mes], uid);
      if (metas.length === 0) return { metas, diario: [], porTipo: [], tipos: [] };
      const filtro = { inicio: mes, fim: hoje, cras: null, funcionario: uid };
      const porTipoNecessario = metas.some((m) => m.tipo_id !== null);
      const [diario, porTipo, tipos] = await Promise.all([
        buscarDesempenhoDiario(filtro),
        porTipoNecessario ? buscarPorTipo(filtro) : Promise.resolve([]),
        porTipoNecessario ? listarTipos(true).catch(() => []) : Promise.resolve([]),
      ]);
      return { metas, diario, porTipo, tipos };
    })()
      .then(({ metas, diario, porTipo, tipos }) => {
        if (!vivo) return;
        const progresso = progressoDasMetas(metas, diario, porTipo, mes, hoje, hoje);
        const geral = progresso.find((p) => p.indicador === 'atendimentos' && p.tipo_id === null);
        setEstado({
          carregado: true,
          progresso,
          diariaAtendimentos: geral && geral.diaria > 0 ? geral.diaria : null,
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
