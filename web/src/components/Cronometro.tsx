import { useEffect, useRef, useState } from 'react';
import type { Cronometro as EstadoHook } from '../hooks/useCronometro';
import { formatarDuracao } from '../lib/duracao';
import { formatarHora } from '../lib/datas';
import { avisoPausa } from '../lib/cronometro';
import { IconePause, IconePlay, IconeRelogio } from './Icones';

interface Props {
  cronometro: EstadoHook;
  erro?: string | null;
  desabilitado?: boolean;
}

const ROTULO_SITUACAO = { parado: 'Parado', rodando: 'Em andamento', pausado: 'Pausado' } as const;

/**
 * ▶ Iniciar / ⏸ Pausar / ▶ Retomar. Exibe hh:mm:ss do tempo ativo. Sem botão Zerar (v3):
 * o cronômetro zera ao salvar, pausa sozinho às 11:30 e às 17:00 e é descartado no dia seguinte.
 * Com o cronômetro PAUSADO e tempo > 0 aparece o link "Descartar este tempo" (P15), com
 * confirmação inline (Cancelar recebe o foco; Esc cancela).
 */
export default function Cronometro({ cronometro, erro, desabilitado }: Props) {
  const { situacao, segundos, estado } = cronometro;
  const avisoAuto = avisoPausa(estado.motivoPausa);
  const [confirmando, setConfirmando] = useState(false);
  const refCancelar = useRef<HTMLButtonElement>(null);
  const refDescartar = useRef<HTMLButtonElement>(null);
  const focarDescartar = useRef(false);
  const podeDescartar = situacao === 'pausado' && segundos > 0 && !desabilitado;
  const mostrarConfirmacao = confirmando && podeDescartar;

  // Se o cronômetro deixar de estar pausado (ex.: retomado em outra aba), fecha a confirmação.
  useEffect(() => {
    if (!podeDescartar) setConfirmando(false);
  }, [podeDescartar]);

  useEffect(() => {
    if (mostrarConfirmacao) refCancelar.current?.focus();
    else if (focarDescartar.current) {
      focarDescartar.current = false;
      refDescartar.current?.focus();
    }
  }, [mostrarConfirmacao]);

  function cancelarDescarte() {
    focarDescartar.current = true;
    setConfirmando(false);
  }

  function confirmarDescarte() {
    setConfirmando(false);
    cronometro.descartar();
    document.getElementById('cronometro-acao')?.focus();
  }

  const principal =
    situacao === 'rodando'
      ? { texto: 'Pausar', icone: <IconePause tamanho={26} />, acao: cronometro.pausar }
      : { texto: situacao === 'pausado' ? 'Retomar' : 'Iniciar', icone: <IconePlay tamanho={26} />, acao: cronometro.iniciar };

  return (
    <fieldset
      className={`cronometro cronometro-${situacao}${erro ? ' com-erro' : ''}`}
      aria-describedby={erro ? 'erro-tempo' : undefined}
    >
      <legend>
        <IconeRelogio /> Tempo gasto no atendimento <span className="obrigatorio" aria-hidden="true">*</span>
        <span className="sr-only"> (obrigatório iniciar o cronômetro)</span>
      </legend>
      <div className="cronometro-corpo">
      <div className="cronometro-linha">
        <span className="cronometro-visor" role="timer" aria-label={`Tempo marcado: ${formatarDuracao(segundos)}`}>
          {formatarDuracao(segundos)}
        </span>
        <span className={`cronometro-situacao situacao-${situacao}`}>
          {ROTULO_SITUACAO[situacao]}
          {estado.inicioEm ? ` · iniciado às ${formatarHora(estado.inicioEm)}` : ''}
        </span>
      </div>
      <div className="cronometro-acoes">
        <button
          id="cronometro-acao"
          type="button"
          className={situacao === 'rodando' ? 'botao-redondo redondo-pausar' : 'botao-redondo redondo-iniciar'}
          onClick={principal.acao}
          disabled={desabilitado}
        >
          <span className="redondo-circulo">{principal.icone}</span>
          <span className="redondo-rotulo">{principal.texto}</span>
        </button>
      </div>
      </div>
      {podeDescartar && !mostrarConfirmacao && (
        <button ref={refDescartar} type="button" className="botao-descartar" onClick={() => setConfirmando(true)}>
          Descartar este tempo
        </button>
      )}
      {mostrarConfirmacao && (
        <div
          className="cronometro-confirmar"
          role="group"
          aria-labelledby="confirmar-descarte-texto"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              cancelarDescarte();
            }
          }}
        >
          <p id="confirmar-descarte-texto">
            Descartar o tempo registrado ({formatarDuracao(segundos)})? Essa ação não pode ser desfeita.
          </p>
          <div className="cronometro-confirmar-acoes">
            <button type="button" className="botao botao-perigo botao-pequeno" onClick={confirmarDescarte}>
              Descartar tempo
            </button>
            <button ref={refCancelar} type="button" className="botao botao-pequeno" onClick={cancelarDescarte}>
              Cancelar
            </button>
          </div>
        </div>
      )}
      {avisoAuto && situacao === 'pausado' && (
        <p className="cronometro-aviso" role="status">{avisoAuto}</p>
      )}
      {cronometro.aviso && situacao === 'parado' && (
        <p className="cronometro-aviso" role="status">{cronometro.aviso}</p>
      )}
      {erro && <p id="erro-tempo" className="erro-campo">{erro}</p>}
      <p className="texto-suave texto-pequeno cronometro-dica">
        Aperte ▶ Iniciar ao começar o atendimento. Pausas não contam. O tempo continua marcado mesmo se a página for recarregada. Pausa automática às 11:30 (almoço) e às 17:00 (fim do expediente).
      </p>
    </fieldset>
  );
}
