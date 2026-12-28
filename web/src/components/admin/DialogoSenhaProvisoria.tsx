import { useId, useState } from 'react';
import Dialogo from '../Dialogo';

/**
 * Exibe a senha provisória UMA vez. A senha só existe na prop recebida (estado local de quem abriu);
 * ao fechar, quem abriu descarta o valor. Nada vai para localStorage, contexto global ou console.
 */
export default function DialogoSenhaProvisoria({
  nome,
  senha,
  titulo = 'Senha provisória',
  onFechar,
}: {
  nome: string;
  senha: string;
  titulo?: string;
  onFechar: () => void;
}) {
  const [status, setStatus] = useState('');
  const descricaoId = useId();
  const senhaId = useId();

  async function copiar() {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('sem clipboard');
      await navigator.clipboard.writeText(senha);
      setStatus('Senha copiada para a área de transferência.');
    } catch {
      // Contexto sem permissão de área de transferência: seleciona o texto para cópia manual.
      const el = document.getElementById(senhaId);
      const sel = window.getSelection?.();
      if (el && sel) {
        const r = document.createRange();
        r.selectNodeContents(el);
        sel.removeAllRanges();
        sel.addRange(r);
      }
      setStatus('Não foi possível copiar automaticamente. A senha foi selecionada: copie com Ctrl+C (ou toque e segure).');
    }
  }

  return (
    <Dialogo titulo={titulo} onFechar={onFechar} fecharComEsc={false} descricaoId={descricaoId} papel="alertdialog">
      <p id={descricaoId}>
        Senha provisória de <strong>{nome}</strong>. Anote agora: <strong>ela não será exibida de novo</strong>.
        Entregue-a pessoalmente (não envie por grupo ou e-mail). No primeiro acesso, a pessoa precisará definir uma nova senha.
      </p>
      <p className="senha-provisoria">
        <span className="sr-only">Senha: </span>
        <code id={senhaId} translate="no" spellCheck={false}>{senha}</code>
      </p>
      <p className="texto-pequeno" role="status" aria-live="polite">{status}</p>
      <div className="acoes">
        <button type="button" className="botao botao-primario" data-foco-inicial onClick={() => void copiar()}>
          Copiar senha
        </button>
        <button type="button" className="botao" onClick={onFechar}>
          Já anotei, fechar
        </button>
      </div>
    </Dialogo>
  );
}
