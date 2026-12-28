export default function ConfiguracaoAusente() {
  return (
    <main className="tela-central">
      <section className="cartao cartao-estreito" aria-labelledby="titulo-config">
        <h1 id="titulo-config">Configuração ausente</h1>
        <p>
          O sistema ainda não foi conectado ao banco de dados. Faltam as variáveis
          <code> VITE_SUPABASE_URL</code> e/ou <code>VITE_SUPABASE_ANON_KEY</code>.
        </p>
        <ul>
          <li>
            <strong>Uso local:</strong> copie <code>web/.env.example</code> para <code>web/.env.local</code>, preencha e
            reinicie <code>npm run dev</code>.
          </li>
          <li>
            <strong>GitHub Pages:</strong> cadastre os <em>secrets</em> do repositório com esses nomes e rode o workflow de
            deploy novamente.
          </li>
        </ul>
        <p className="texto-suave">Use apenas a chave pública (anon). Nunca use a chave service_role no navegador.</p>
      </section>
    </main>
  );
}
