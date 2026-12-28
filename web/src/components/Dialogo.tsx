import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from 'react';

const FOCAVEIS = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Diálogo modal acessível (sem dependências): role="dialog" + aria-modal, foco inicial no
 * primeiro elemento (ou em `focoInicial`), Tab preso dentro do diálogo, Esc fecha (se permitido)
 * e o foco volta ao elemento que abriu o diálogo.
 */
export default function Dialogo({
  titulo,
  children,
  onFechar,
  fecharComEsc = true,
  descricaoId,
  papel = 'dialog',
}: {
  titulo: string;
  children: ReactNode;
  onFechar: () => void;
  fecharComEsc?: boolean;
  descricaoId?: string;
  papel?: 'dialog' | 'alertdialog';
}) {
  const ref = useRef<HTMLDivElement>(null);
  const tituloId = useId();
  const onFecharRef = useRef(onFechar);
  onFecharRef.current = onFechar;

  useEffect(() => {
    const anterior = document.activeElement as HTMLElement | null;
    const caixa = ref.current;
    const alvo = caixa?.querySelector<HTMLElement>('[data-foco-inicial]') ?? caixa?.querySelector<HTMLElement>(FOCAVEIS);
    (alvo ?? caixa)?.focus();
    return () => {
      if (anterior && document.contains(anterior)) anterior.focus();
    };
  }, []);

  function teclas(e: KeyboardEvent) {
    if (e.key === 'Escape' && fecharComEsc) {
      e.stopPropagation();
      onFecharRef.current();
      return;
    }
    if (e.key !== 'Tab' || !ref.current) return;
    const itens = [...ref.current.querySelectorAll<HTMLElement>(FOCAVEIS)];
    if (itens.length === 0) {
      e.preventDefault();
      return;
    }
    const primeiro = itens[0];
    const ultimo = itens[itens.length - 1];
    if (e.shiftKey && document.activeElement === primeiro) {
      e.preventDefault();
      ultimo.focus();
    } else if (!e.shiftKey && document.activeElement === ultimo) {
      e.preventDefault();
      primeiro.focus();
    }
  }

  return (
    <div className="dialogo-fundo">
      <div
        ref={ref}
        className="dialogo"
        role={papel}
        aria-modal="true"
        aria-labelledby={tituloId}
        aria-describedby={descricaoId}
        tabIndex={-1}
        onKeyDown={teclas}
      >
        <h2 id={tituloId} className="dialogo-titulo">{titulo}</h2>
        {children}
      </div>
    </div>
  );
}
