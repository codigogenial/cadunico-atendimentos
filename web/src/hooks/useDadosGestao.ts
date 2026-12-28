import { useCallback, useEffect, useRef, useState } from 'react';
import {
  buscarDesempenhoDiario,
  buscarDesempenhoHorario,
  buscarDesempenhoMetas,
  buscarDiasDisponiveis,
  buscarPorTipo,
  contarComTempo,
  mensagemErroGestao,
  type FiltroDesempenho,
} from '../lib/dadosGestao';
import { erroPeriodo, type LinhaDiaria, type LinhaHoraria } from '../lib/gestao';
import type { LinhaDesempenhoMeta, LinhaDiaDisponivel, LinhaRelatorio } from '../lib/types';

export interface DadosGestao {
  diario: LinhaDiaria[];
  horario: LinhaHoraria[];
  porTipo: LinhaRelatorio[];
  /** v5: desempenho_metas (meta ajustada, realizado, projeção, status). */
  metasServidor: LinhaDesempenhoMeta[];
  /** v5: dias_disponiveis (feriados e ausências por dia e servidor). */
  dias: LinhaDiaDisponivel[];
  /** v5: atendimentos com tempo registrado (null se a contagem falhar). */
  comTempo: number | null;
}

const VAZIO: DadosGestao = { diario: [], horario: [], porTipo: [], metasServidor: [], dias: [], comTempo: null };

/**
 * Carrega tudo o que a Gestão e o Relatório precisam para um filtro. Ao trocar o filtro mantém os dados
 * anteriores (a tela os mostra esmaecidos) até a nova resposta chegar; respostas atrasadas são descartadas.
 */
export function useDadosGestao(filtro: FiltroDesempenho | null) {
  const [dados, setDados] = useState<DadosGestao>(VAZIO);
  const [carregando, setCarregando] = useState(false);
  const [carregado, setCarregado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [versao, setVersao] = useState(0);
  const pedido = useRef(0);
  const chave = filtro ? `${filtro.inicio}|${filtro.fim}|${filtro.cras ?? ''}|${filtro.funcionario ?? ''}` : '';

  useEffect(() => {
    if (!filtro) return;
    const invalido = erroPeriodo(filtro.inicio, filtro.fim);
    if (invalido) {
      setErro(invalido);
      return;
    }
    const meu = ++pedido.current;
    setCarregando(true);
    setErro(null);
    Promise.all([
      buscarDesempenhoDiario(filtro),
      buscarDesempenhoHorario(filtro),
      buscarPorTipo(filtro),
      buscarDesempenhoMetas(filtro),
      buscarDiasDisponiveis(filtro),
      contarComTempo(filtro).catch(() => null),
    ])
      .then(([diario, horario, porTipo, metasServidor, dias, comTempo]) => {
        if (meu !== pedido.current) return;
        setDados({ diario, horario, porTipo, metasServidor, dias, comTempo });
        setCarregado(true);
      })
      .catch((e) => {
        if (meu !== pedido.current) return;
        setErro(`Não foi possível carregar os dados de desempenho. ${mensagemErroGestao(e)}`);
      })
      .finally(() => {
        if (meu === pedido.current) setCarregando(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave, versao]);

  const recarregar = useCallback(() => setVersao((v) => v + 1), []);
  return { ...dados, carregando, carregado, erro, recarregar };
}
