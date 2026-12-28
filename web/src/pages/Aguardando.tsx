import { useAuth } from '../lib/auth';

export default function Aguardando({ erro }: { erro: string | null }) {
  const { perfil, session, sair, recarregarPerfil } = useAuth();
  const inativo = perfil && !perfil.ativo;
  return (
    <main className="tela-central">
      <section className="cartao cartao-estreito" aria-labelledby="titulo-aguardando">
        <h1 id="titulo-aguardando">{erro ? 'Erro ao carregar perfil' : inativo ? 'Acesso desativado' : 'Aguardando liberação'}</h1>
        {erro ? (
          <p>{erro}</p>
        ) : inativo ? (
          <p>Seu usuário está desativado. Procure o administrador do sistema.</p>
        ) : (
          <p>
            Olá{perfil?.nome ? `, ${perfil.nome}` : ''}! Seu acesso ({session?.user.email}) foi criado, mas ainda
            aguarda liberação pelo administrador, que precisa vincular você a um CRAS.
          </p>
        )}
        <div className="acoes">
          <button type="button" className="botao botao-primario" onClick={() => void recarregarPerfil()}>
            Verificar novamente
          </button>
          <button type="button" className="botao" onClick={() => void sair()}>
            Sair
          </button>
        </div>
      </section>
    </main>
  );
}
