import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase, mensagemErro } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import Mensagem, { type MensagemEstado } from '../components/Mensagem';

const MINIMO = 8;

export default function RedefinirSenha() {
  const { session, perfil, recuperacaoSenha, concluirRecuperacao, sair, marcarSenhaTrocada } = useAuth();
  const navigate = useNavigate();
  const [senha, setSenha] = useState('');
  const [confirmacao, setConfirmacao] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [msg, setMsg] = useState<MensagemEstado | null>(null);

  async function salvar(e: FormEvent) {
    e.preventDefault();
    setMsg(null);
    if (senha.length < MINIMO) {
      setMsg({ tipo: 'erro', texto: `A senha deve ter pelo menos ${MINIMO} caracteres.` });
      return;
    }
    if (senha !== confirmacao) {
      setMsg({ tipo: 'erro', texto: 'A confirmação não confere com a nova senha.' });
      return;
    }
    setEnviando(true);
    const { error } = await supabase.auth.updateUser({ password: senha });
    setEnviando(false);
    if (error) {
      setMsg({ tipo: 'erro', texto: mensagemErro(error) });
      return;
    }
    // Encerra as demais sessões da conta (outros aparelhos/navegadores): uma sessão
    // esquecida aberta ou roubada perde o acesso junto com a senha antiga.
    await supabase.auth.signOut({ scope: 'others' }).catch(() => undefined);
    // v5.1: se a pessoa estava com senha provisória e redefiniu pelo link, a troca já vale.
    if (perfil?.trocar_senha) {
      const { error: erroRpc } = await supabase.rpc('senha_trocada');
      if (!erroRpc) marcarSenhaTrocada();
    }
    setSenha('');
    setConfirmacao('');
    setMsg({ tipo: 'sucesso', texto: 'Senha alterada com sucesso.' });
    if (recuperacaoSenha) {
      setTimeout(() => {
        concluirRecuperacao();
        navigate('/', { replace: true });
      }, 1200);
    }
  }

  const conteudo = !session ? (
    <>
      <h1 id="titulo-senha">Link inválido ou expirado</h1>
      <p>Não foi possível validar o link de redefinição. Solicite um novo na tela de login.</p>
      <button type="button" className="botao botao-primario" onClick={() => { concluirRecuperacao(); navigate('/login', { replace: true }); }}>
        Ir para o login
      </button>
    </>
  ) : (
    <>
      <h1 id="titulo-senha">{recuperacaoSenha ? 'Criar nova senha' : 'Alterar senha'}</h1>
      {recuperacaoSenha && (
        // Anti "fixação de sessão": um link de recuperação forjado com o token de OUTRA conta
        // logaria a vítima na conta do atacante. Mostrar o e-mail permite perceber e sair.
        <p className="texto-suave texto-pequeno">
          Conta: <strong>{session.user.email}</strong>. Se este não for o seu e-mail, não defina a senha e{' '}
          <button type="button" className="botao-link" onClick={() => { void sair(); navigate('/login', { replace: true }); }}>
            saia
          </button>
          .
        </p>
      )}
      <Mensagem msg={msg} onFechar={() => setMsg(null)} />
      <form onSubmit={salvar}>
        <input type="email" autoComplete="username" value={session.user.email ?? ''} readOnly hidden />
        <div className="campo">
          <label htmlFor="nova-senha">Nova senha</label>
          <input id="nova-senha" type="password" autoComplete="new-password" minLength={MINIMO} required value={senha} onChange={(e) => setSenha(e.target.value)} aria-describedby="dica-senha" />
          <small id="dica-senha" className="dica">Mínimo de {MINIMO} caracteres.</small>
        </div>
        <div className="campo">
          <label htmlFor="conf-senha">Confirmar nova senha</label>
          <input id="conf-senha" type="password" autoComplete="new-password" minLength={MINIMO} required value={confirmacao} onChange={(e) => setConfirmacao(e.target.value)} />
        </div>
        <button type="submit" className="botao botao-primario" disabled={enviando}>
          {enviando ? 'Salvando…' : 'Salvar nova senha'}
        </button>
      </form>
    </>
  );

  if (recuperacaoSenha || !session) {
    return (
      <main className="tela-central">
        <section className="cartao cartao-estreito" aria-labelledby="titulo-senha">{conteudo}</section>
      </main>
    );
  }
  return <section className="cartao cartao-estreito" aria-labelledby="titulo-senha">{conteudo}</section>;
}
