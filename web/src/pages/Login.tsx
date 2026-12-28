import { useState, type FormEvent } from 'react';
import { supabase, mensagemErro } from '../lib/supabase';
import { retornoAuth } from '../lib/capturaHash';
import Mensagem, { type MensagemEstado } from '../components/Mensagem';
import BotaoTema from '../components/BotaoTema';

function urlRetorno(): string {
  // Volta para a própria aplicação (sem fragmento); o app detecta type=recovery no retorno.
  return window.location.origin + window.location.pathname;
}

export default function Login() {
  const [modo, setModo] = useState<'entrar' | 'esqueci'>('entrar');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [msg, setMsg] = useState<MensagemEstado | null>(
    retornoAuth.erro ? { tipo: 'erro', texto: retornoAuth.erro } : null,
  );

  async function entrar(e: FormEvent) {
    e.preventDefault();
    setMsg(null);
    setEnviando(true);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password: senha });
    setEnviando(false);
    if (error) setMsg({ tipo: 'erro', texto: mensagemErro(error) });
  }

  async function recuperar(e: FormEvent) {
    e.preventDefault();
    setMsg(null);
    setEnviando(true);
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: urlRetorno() });
    setEnviando(false);
    if (error && /rate limit|too many/i.test(error.message)) {
      setMsg({ tipo: 'erro', texto: mensagemErro(error) });
      return;
    }
    // Mensagem neutra: não revela se o e-mail está cadastrado.
    setMsg({
      tipo: 'sucesso',
      texto: 'Se este e-mail estiver cadastrado, você receberá um link para criar uma nova senha. Verifique também o spam.',
    });
  }

  return (
    <main className="tela-central tela-login">
      <BotaoTema className="botao-tema botao-tema-flutuante" />
      <section className="cartao cartao-estreito" aria-labelledby="titulo-login">
        <div className="login-marca" aria-hidden="true">✓</div>
        <h1 id="titulo-login" className="login-titulo">Registro de Atendimentos</h1>
        <p className="login-subtitulo">CadÚnico · Carnaubal-CE</p>

        <Mensagem msg={msg} onFechar={() => setMsg(null)} />

        {modo === 'entrar' ? (
          <form onSubmit={entrar} noValidate={false}>
            <div className="campo">
              <label htmlFor="email">E-mail</label>
              <input id="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div className="campo">
              <label htmlFor="senha">Senha</label>
              <input id="senha" type="password" autoComplete="current-password" required value={senha} onChange={(e) => setSenha(e.target.value)} />
            </div>
            <button type="submit" className="botao botao-primario botao-bloco" disabled={enviando}>
              {enviando ? 'Entrando…' : 'Entrar'}
            </button>
            <button type="button" className="botao-link" onClick={() => { setModo('esqueci'); setMsg(null); }}>
              Esqueci minha senha
            </button>
          </form>
        ) : (
          <form onSubmit={recuperar}>
            <p>Informe seu e-mail. Enviaremos um link para você criar uma nova senha.</p>
            <div className="campo">
              <label htmlFor="email-rec">E-mail</label>
              <input id="email-rec" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <button type="submit" className="botao botao-primario botao-bloco" disabled={enviando}>
              {enviando ? 'Enviando…' : 'Enviar link'}
            </button>
            <button type="button" className="botao-link" onClick={() => { setModo('entrar'); setMsg(null); }}>
              Voltar para o login
            </button>
          </form>
        )}
        <p className="texto-suave texto-pequeno">
          Não tem acesso? Peça ao administrador do sistema para criar seu usuário.
        </p>
      </section>
      <footer className="credito-login">
        Desenvolvido por <strong>Código Genial</strong>
      </footer>
    </main>
  );
}
