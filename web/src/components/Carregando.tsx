export default function Carregando({ texto = 'Carregando…', telaCheia = false }: { texto?: string; telaCheia?: boolean }) {
  return (
    <div className={telaCheia ? 'carregando tela-cheia' : 'carregando'} role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      <span>{texto}</span>
    </div>
  );
}
