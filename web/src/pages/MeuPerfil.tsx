import { useState, type FormEvent } from 'react';
import Mensagem, { type MensagemEstado } from '../components/Mensagem';
import EditorFoto from '../components/EditorFoto';
import { ROTULO_PAPEL } from '../components/CartaoPerfil';
import { useAuth } from '../lib/auth';
import { atualizarPerfil } from '../lib/dados';
import { mensagemErro } from '../lib/supabase';
import { somenteDigitos } from '../lib/validacao';
import {
  MSG_USUARIO_DUPLICADO,
  ehUsuarioDuplicado,
  mascararTelefone,
  normalizarUsuario,
  validarTelefone,
  validarUsuario,
} from '../lib/perfil';

type Campo = 'nome' | 'usuario' | 'telefone';
type Erros = Partial<Record<Campo, string>>;

/** Validação pura do formulário "Meu perfil" (exportada para testes). */
export function validarMeuPerfil(v: { nome: string; usuario: string; telefone: string }): Erros {
  const erros: Erros = {};
  const nome = v.nome.trim();
  if (!nome) erros.nome = 'Informe seu nome.';
  else if (nome.length > 120) erros.nome = 'Nome muito longo (máximo 120 caracteres).';
  const usuario = normalizarUsuario(v.usuario);
  if (!usuario) erros.usuario = 'Escolha um nome de usuário.';
  else {
    const e = validarUsuario(usuario);
    if (e) erros.usuario = e;
  }
  const tel = somenteDigitos(v.telefone);
  if (!tel) erros.telefone = 'Informe seu telefone com DDD.';
  else {
    const e = validarTelefone(tel);
    if (e) erros.telefone = e;
  }
  return erros;
}

export default function MeuPerfil() {
  const { perfil, session, crasNome, recarregarPerfil } = useAuth();
  const [nome, setNome] = useState(perfil?.nome ?? '');
  const [usuario, setUsuario] = useState(perfil?.usuario ?? '');
  const [telefone, setTelefone] = useState(mascararTelefone(perfil?.telefone));
  const [erros, setErros] = useState<Erros>({});
  const [msg, setMsg] = useState<MensagemEstado | null>(null);
  const [salvando, setSalvando] = useState(false);

  if (!perfil) return null;
  const uid = perfil.id;
  const email = perfil.email ?? session?.user.email ?? '';

  async function salvar(e: FormEvent) {
    e.preventDefault();
    setMsg(null);
    const novos = validarMeuPerfil({ nome, usuario, telefone });
    setErros(novos);
    const primeiro = (['nome', 'usuario', 'telefone'] as Campo[]).find((c) => novos[c]);
    if (primeiro) {
      setMsg({ tipo: 'erro', texto: 'Corrija os campos destacados antes de salvar.' });
      document.getElementById(`perfil-${primeiro}`)?.focus();
      return;
    }
    setSalvando(true);
    try {
      await atualizarPerfil(uid, {
        nome: nome.trim(),
        usuario: normalizarUsuario(usuario),
        telefone: somenteDigitos(telefone),
      });
      await recarregarPerfil();
      setMsg({ tipo: 'sucesso', texto: 'Perfil atualizado.' });
    } catch (err) {
      if (ehUsuarioDuplicado(err)) {
        setErros({ usuario: MSG_USUARIO_DUPLICADO });
        setMsg({ tipo: 'erro', texto: MSG_USUARIO_DUPLICADO });
        document.getElementById('perfil-usuario')?.focus();
      } else {
        setMsg({ tipo: 'erro', texto: `Não foi possível salvar o perfil. ${mensagemErro(err)}` });
      }
    } finally {
      setSalvando(false);
    }
  }

  const props = (c: Campo) => ({
    id: `perfil-${c}`,
    'aria-invalid': erros[c] ? true : undefined,
    'aria-describedby': erros[c] ? `erro-perfil-${c}` : `dica-perfil-${c}`,
  });
  const erroDe = (c: Campo) => (erros[c] ? <p id={`erro-perfil-${c}`} className="erro-campo">{erros[c]}</p> : null);
  const limpar = (c: Campo) => erros[c] && setErros((x) => ({ ...x, [c]: undefined }));

  return (
    <section className="cartao meu-perfil" aria-labelledby="titulo-perfil">
      <h2 id="titulo-perfil">Meu perfil</h2>
      <Mensagem msg={msg} onFechar={() => setMsg(null)} />
      <div className="meu-perfil-grade">
        <div className="meu-perfil-foto">
          <EditorFoto uid={uid} nome={perfil.nome} avatarPath={perfil.avatar_path} notificar={setMsg} onAlterado={() => void recarregarPerfil()} />
          {!perfil.avatar_path && (
            <p className="texto-suave texto-pequeno dica-foto">Adicione uma foto para facilitar a identificação.</p>
          )}
          <p className="perfil-papel">{ROTULO_PAPEL[perfil.papel]}</p>
          {crasNome && <p className="perfil-cras">{crasNome}</p>}
        </div>
        <form className="meu-perfil-form" onSubmit={salvar} noValidate>
          <div className="campo">
            <label htmlFor="perfil-nome">Nome <span className="obrigatorio" aria-hidden="true">*</span></label>
            <input
              {...props('nome')}
              type="text"
              autoComplete="name"
              required
              maxLength={120}
              value={nome}
              onChange={(e) => {
                setNome(e.target.value);
                limpar('nome');
              }}
            />
            <span id="dica-perfil-nome" className="sr-only">Nome exibido no sistema.</span>
            {erroDe('nome')}
          </div>
          <div className="campo">
            <label htmlFor="perfil-usuario">Nome de usuário <span className="obrigatorio" aria-hidden="true">*</span></label>
            <div className="campo-prefixo">
              <span aria-hidden="true">@</span>
              <input
                {...props('usuario')}
                type="text"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                required
                maxLength={31}
                value={usuario}
                onChange={(e) => {
                  setUsuario(normalizarUsuario(e.target.value).replace(/\s+/g, ''));
                  limpar('usuario');
                }}
              />
            </div>
            <span id="dica-perfil-usuario" className="texto-suave texto-pequeno">
              3 a 30 caracteres: letras minúsculas, números, ponto ou sublinhado.
            </span>
            {erroDe('usuario')}
          </div>
          <div className="campo">
            <label htmlFor="perfil-email">E-mail</label>
            <input id="perfil-email" type="email" value={email} readOnly aria-describedby="dica-perfil-email" />
            <span id="dica-perfil-email" className="texto-suave texto-pequeno">
              O e-mail é usado para entrar e só pode ser alterado pela administração.
            </span>
          </div>
          <div className="campo">
            <label htmlFor="perfil-telefone">Telefone <span className="obrigatorio" aria-hidden="true">*</span></label>
            <input
              {...props('telefone')}
              type="tel"
              inputMode="numeric"
              autoComplete="tel-national"
              required
              placeholder="(88) 99999-9999"
              maxLength={15}
              value={telefone}
              onChange={(e) => {
                setTelefone(mascararTelefone(e.target.value));
                limpar('telefone');
              }}
            />
            <span id="dica-perfil-telefone" className="texto-suave texto-pequeno">Com DDD.</span>
            {erroDe('telefone')}
          </div>
          <div className="acoes">
            <button type="submit" className="botao botao-primario" disabled={salvando}>
              {salvando ? 'Salvando…' : 'Salvar perfil'}
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}
