export interface MensagemEstado {
  tipo: 'sucesso' | 'erro' | 'info';
  texto: string;
}

export default function Mensagem({ msg, onFechar }: { msg: MensagemEstado | null; onFechar?: () => void }) {
  if (!msg) return null;
  return (
    <div className={`mensagem mensagem-${msg.tipo}`} role={msg.tipo === 'erro' ? 'alert' : 'status'} aria-live="polite">
      <span>{msg.texto}</span>
      {onFechar && (
        <button type="button" className="mensagem-fechar" onClick={onFechar} aria-label="Fechar mensagem">
          ×
        </button>
      )}
    </div>
  );
}
