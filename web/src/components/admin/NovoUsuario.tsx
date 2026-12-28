import { useEffect, useRef, useState, type FormEvent } from 'react';
import Mensagem, { type MensagemEstado } from '../Mensagem';
import { mascararTelefone, normalizarUsuario } from '../../lib/perfil';
import { criarUsuario, validarNovoUsuario, type CampoNovoUsuario, type FormNovoUsuario } from '../../lib/adminUsuarios';
import type { Cras, Papel } from '../../lib/types';

const PAPEIS: { valor: Papel; rotulo: string }[] = [
  { valor: 'funcionario', rotulo: 'Funcionário(a)' },
  { valor: 'coordenador', rotulo: 'Coordenador(a)' },
  { valor: 'admin', rotulo: 'Administrador(a)' },
];

const VAZIO: FormNovoUsuario = { nome: '', email: '', telefone: '', usuario: '', papel: 'funcionario', cras_id: '' };

/**
 * Formulário "Novo usuário" (v5.1). Ao criar, entrega nome + senha provisória a quem chamou
 * (que mostra o diálogo de exibição única) e não guarda a senha.
 */
export default function NovoUsuario({
  cras,
  onCriado,
  onCancelar,
}: {
  cras: Cras[];
  onCriado: (nome: string, senha: string) => void;
  onCancelar: () => void;
}) {
  const [f, setF] = useState<FormNovoUsuario>(VAZIO);
  const [erros, setErros] = useState<Partial<Record<CampoNovoUsuario, string>>>({});
  const [msg, setMsg] = useState<MensagemEstado | null>(null);
  const [enviando, setEnviando] = useState(false);
  const primeiroRef = useRef<HTMLInputElement>(null);
  const ativos = cras.filter((c) => c.ativo);

  useEffect(() => {
    primeiroRef.current?.focus();
  }, []);

  function alterar<K extends CampoNovoUsuario>(campo: K, valor: FormNovoUsuario[K]) {
    setF((a) => ({ ...a, [campo]: valor }));
    if (erros[campo]) setErros((e) => ({ ...e, [campo]: undefined }));
  }

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setMsg(null);
    const v = validarNovoUsuario(f, ativos);
    if (!v.ok) {
      setErros(v.erros);
      const primeiro = (Object.keys(v.erros) as CampoNovoUsuario[])[0];
      document.getElementById(`nu-${primeiro}`)?.focus();
      setMsg({ tipo: 'erro', texto: 'Corrija os campos destacados.' });
      return;
    }
    setErros({});
    setEnviando(true);
    const r = await criarUsuario(v.pedido);
    setEnviando(false);
    if (!r.ok) {
      setMsg({ tipo: 'erro', texto: r.erro });
      return;
    }
    onCriado(v.pedido.nome, r.dados.senha_provisoria);
  }

  function props(campo: CampoNovoUsuario, dica?: string) {
    const ids = [erros[campo] ? `nu-${campo}-erro` : '', dica ? `nu-${campo}-dica` : ''].filter(Boolean).join(' ');
    return { id: `nu-${campo}`, 'aria-invalid': !!erros[campo], 'aria-describedby': ids || undefined };
  }
  const erro = (campo: CampoNovoUsuario) =>
    erros[campo] ? <p id={`nu-${campo}-erro`} className="erro-campo">{erros[campo]}</p> : null;

  return (
    <form className="cartao-usuario form-novo-usuario" onSubmit={enviar} noValidate aria-labelledby="titulo-novo-usuario">
      <h3 id="titulo-novo-usuario" className="cartao-usuario-nome">Novo usuário</h3>
      <p className="texto-suave texto-pequeno">
        Uma senha provisória será gerada e exibida uma única vez. No primeiro acesso, a pessoa define a própria senha.
      </p>
      <Mensagem msg={msg} onFechar={() => setMsg(null)} />
      <div className="cartao-usuario-campos">
        <div className="campo">
          <label htmlFor="nu-nome">Nome completo</label>
          <input ref={primeiroRef} type="text" maxLength={120} autoComplete="off" required value={f.nome} onChange={(e) => alterar('nome', e.target.value)} {...props('nome')} />
          {erro('nome')}
        </div>
        <div className="campo">
          <label htmlFor="nu-email">E-mail</label>
          <input type="email" maxLength={254} autoComplete="off" autoCapitalize="none" spellCheck={false} required value={f.email} onChange={(e) => alterar('email', e.target.value)} {...props('email')} />
          {erro('email')}
        </div>
        <div className="campo">
          <label htmlFor="nu-telefone">Telefone (opcional)</label>
          <input
            type="tel"
            inputMode="numeric"
            maxLength={15}
            placeholder="(88) 99999-9999"
            value={f.telefone}
            onChange={(e) => alterar('telefone', mascararTelefone(e.target.value))}
            {...props('telefone', 'dica')}
          />
          <small id="nu-telefone-dica" className="dica">DDD + número (10 ou 11 dígitos).</small>
          {erro('telefone')}
        </div>
        <div className="campo">
          <label htmlFor="nu-usuario">Nome de usuário (opcional)</label>
          <input
            type="text"
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            maxLength={31}
            placeholder="ex.: maria.silva"
            value={f.usuario}
            onChange={(e) => alterar('usuario', normalizarUsuario(e.target.value).replace(/\s+/g, ''))}
            {...props('usuario', 'dica')}
          />
          <small id="nu-usuario-dica" className="dica">3 a 30: letras minúsculas, números, ponto ou sublinhado.</small>
          {erro('usuario')}
        </div>
        <div className="campo">
          <label htmlFor="nu-papel">Papel</label>
          <select value={f.papel} onChange={(e) => alterar('papel', e.target.value as Papel)} {...props('papel')}>
            {PAPEIS.map((p) => <option key={p.valor} value={p.valor}>{p.rotulo}</option>)}
          </select>
          {erro('papel')}
        </div>
        <div className="campo">
          <label htmlFor="nu-cras_id">CRAS{f.papel === 'admin' ? ' (opcional para administrador)' : ''}</label>
          <select value={f.cras_id} onChange={(e) => alterar('cras_id', e.target.value)} {...props('cras_id')}>
            <option value="">{f.papel === 'admin' ? '— sem CRAS —' : '— escolha o CRAS —'}</option>
            {ativos.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
          </select>
          {erro('cras_id')}
        </div>
      </div>
      <div className="acoes">
        <button type="submit" className="botao botao-primario" disabled={enviando}>
          {enviando ? 'Criando…' : 'Criar usuário'}
        </button>
        <button type="button" className="botao" disabled={enviando} onClick={onCancelar}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
