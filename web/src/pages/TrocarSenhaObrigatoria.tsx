import { useEffect, useRef, useState, type FormEvent } from 'react';
import { supabase, mensagemErro } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import Mensagem, { type MensagemEstado } from '../components/Mensagem';
import BotaoTema from '../components/BotaoTema';
import { SENHA_MINIMO, erroNovaSenha, requisitosSenha } from '../lib/adminUsuarios';

/**
 * v5.1 — "Defina sua nova senha": exibida no lugar de QUALQUER rota enquanto perfil.trocar_senha = true.
 * Fluxo: auth.updateUser({password}) e depois rpc('senha_trocada'). Se a senha mudou mas a RPC falhou,
 * oferece só "tentar concluir" (repetir o updateUser com a mesma senha seria recusado).
 */
export default function TrocarSenhaObrigatoria() {
  const { session, perfil, sair, marcarSenhaTrocada } = useAuth();
  const [senha, setSenha] = useState('');
  const [confirmacao, setConfirmacao] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [senhaAlterada, setSenhaAlterada] = useState(false);
  const [msg, setMsg] = useState<MensagemEstado | null>(null);
  const tituloRef = useRef<HTMLHeadingElement>(null);
  const req = requisitosSenha(senha);
  const confere = senha.length > 0 && senha === confirmacao;

  useEffect(() => {
    tituloRef.current?.focus();
  }, []);

  async function concluir() {
    const { error } = await supabase.rpc('senha_trocada');
    if (error) {
      setMsg({ tipo: 'erro', texto: mensagemErro(error) });
      return;
    }
    // Encerra outras sessões da conta (best effort), como na troca de senha comum.
    await supabase.auth.signOut({ scope: 'others' }).catch(() => undefined);
    setSenha('');
    setConfirmacao('');
    marcarSenhaTrocada();
  }

  async function salvar(e: FormEvent) {
    e.preventDefault();
    setMsg(null);
    if (!senhaAlterada) {
      const erro = erroNovaSenha(senha, confirmacao);
      if (erro) {
        setMsg({ tipo: 'erro', texto: erro });
        return;
      }
    }
    setEnviando(true);
    try {
      if (!senhaAlterada) {
        const { error } = await supabase.auth.updateUser({ password: senha });
        if (error) {
          setMsg({ tipo: 'erro', texto: mensagemErro(error) });
          return;
        }
        setSenhaAlterada(true);
      }
      await concluir();
    } catch (err) {
      setMsg({ tipo: 'erro', texto: mensagemErro(err) });
    } finally {
      setEnviando(false);
    }
  }

  const item = (ok: boolean, texto: string) => (
    <li className={ok ? 'requisito requisito-ok' : 'requisito'}>
      <span aria-hidden="true">{ok ? '✓' : '•'}</span> {texto}
      <span className="sr-only">{ok ? ' (atendido)' : ' (pendente)'}</span>
    </li>
  );

  return (
    <main className="tela-central">
      <BotaoTema className="botao-tema botao-tema-flutuante" />
      <section className="cartao cartao-estreito" aria-labelledby="titulo-troca-senha">
        <h1 id="titulo-troca-senha" ref={tituloRef} tabIndex={-1}>Defina sua nova senha</h1>
        <p>
          Olá{perfil?.nome ? `, ${perfil.nome}` : ''}! Você entrou com uma senha provisória. Para continuar, crie uma
          senha pessoal, diferente da provisória. Não compartilhe sua senha.
        </p>
        <Mensagem msg={msg} onFechar={() => setMsg(null)} />
        {senhaAlterada ? (
          <form onSubmit={salvar}>
            <p>Sua senha já foi alterada, mas não foi possível concluir o processo. Tente concluir novamente.</p>
            <div className="acoes">
              <button type="submit" className="botao botao-primario" disabled={enviando}>
                {enviando ? 'Concluindo…' : 'Tentar concluir novamente'}
              </button>
              <button type="button" className="botao" onClick={() => void sair()}>Sair</button>
            </div>
          </form>
        ) : (
          <form onSubmit={salvar} noValidate>
            <input type="email" autoComplete="username" value={session?.user.email ?? ''} readOnly hidden />
            <div className="campo">
              <label htmlFor="troca-nova">Nova senha</label>
              <input id="troca-nova" type="password" autoComplete="new-password" required value={senha} onChange={(e) => setSenha(e.target.value)} aria-describedby="troca-requisitos" />
            </div>
            <div className="campo">
              <label htmlFor="troca-conf">Confirmar nova senha</label>
              <input id="troca-conf" type="password" autoComplete="new-password" required value={confirmacao} onChange={(e) => setConfirmacao(e.target.value)} />
            </div>
            <ul id="troca-requisitos" className="requisitos-senha" aria-live="polite" aria-label="Requisitos da senha">
              {item(req.tamanho, `Pelo menos ${SENHA_MINIMO} caracteres`)}
              {item(req.letra, 'Pelo menos uma letra')}
              {item(req.numero, 'Pelo menos um número')}
              {item(confere, 'Confirmação igual à nova senha')}
            </ul>
            <div className="acoes">
              <button type="submit" className="botao botao-primario" disabled={enviando}>
                {enviando ? 'Salvando…' : 'Salvar nova senha'}
              </button>
              <button type="button" className="botao" onClick={() => void sair()}>Sair</button>
            </div>
          </form>
        )}
      </section>
    </main>
  );
}
