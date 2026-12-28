import { useCallback, useEffect, useRef, useState } from 'react';
import { mensagemErro } from '../lib/supabase';
import { buscarDesempenhoDiario, buscarDesempenhoHorario, buscarPorTipo, listarMetas, type FiltroDesempenho } from '../lib/dadosGestao';
import { erroPeriodo, mesesDoPeriodo, type LinhaDiaria, type LinhaHoraria, type Meta } from '../lib/gestao';
import type { LinhaRelatorio } from '../lib/types';

export interface DadosGestao {
  diario: LinhaDiaria[];
  horario: LinhaHoraria[];
  porTipo: LinhaRelatorio[];
  metas: Meta[];
}

const VAZIO: DadosGestao = { diario: [], horario: [], porTipo: [], metas: [] };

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
      listarMetas(mesesDoPeriodo(filtro.inicio, filtro.fim), filtro.funcionario),
    ])
      .then(([diario, horario, porTipo, metas]) => {
        if (meu !== pedido.current) return;
        setDados({ diario, horario, porTipo, metas });
        setCarregado(true);
      })
      .catch((e) => {
        if (meu !== pedido.current) return;
        setErro(`Não foi possível carregar os dados de desempenho. ${mensagemErro(e)}`);
      })
      .finally(() => {
        if (meu === pedido.current) setCarregando(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave, versao]);

  const recarregar = useCallback(() => setVersao((v) => v + 1), []);
  return { ...dados, carregando, carregado, erro, recarregar };
}
