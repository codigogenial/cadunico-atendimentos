import { useEffect, useState } from 'react';
import { aplicarTema, salvarTema, temaAtual, temaSalvo, type Tema } from '../lib/tema';
import { IconeLua, IconeSol } from './Icones';

/** Alterna tema claro/escuro. Sem escolha salva, acompanha o tema do sistema. */
export default function BotaoTema({ className = 'botao-tema', comTexto = false }: { className?: string; comTexto?: boolean }) {
  const [tema, setTema] = useState<Tema>(() => temaAtual());

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!mq) return;
    const aoMudar = (e: MediaQueryListEvent) => {
      if (temaSalvo()) return; // o usuário já escolheu: não segue mais o sistema
      const novo: Tema = e.matches ? 'escuro' : 'claro';
      aplicarTema(novo);
      setTema(novo);
    };
    mq.addEventListener?.('change', aoMudar);
    return () => mq.removeEventListener?.('change', aoMudar);
  }, []);

  function alternar() {
    const novo: Tema = tema === 'escuro' ? 'claro' : 'escuro';
    aplicarTema(novo);
    salvarTema(novo);
    setTema(novo);
  }

  const rotulo = tema === 'escuro' ? 'Ativar tema claro' : 'Ativar tema escuro';
  return (
    <button type="button" className={className} onClick={alternar} aria-label={rotulo} title={rotulo}>
      {tema === 'escuro' ? <IconeSol /> : <IconeLua />}
      {comTexto && <span className="lateral-texto" aria-hidden="true">{tema === 'escuro' ? 'Tema claro' : 'Tema escuro'}</span>}
    </button>
  );
}
