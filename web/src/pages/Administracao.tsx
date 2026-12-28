import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import Carregando from '../components/Carregando';
import Mensagem, { type MensagemEstado } from '../components/Mensagem';
import EditorFoto from '../components/EditorFoto';
import { atualizarPerfil, listarCras, listarPerfis, listarTipos } from '../lib/dados';
import { MSG_USUARIO_DUPLICADO, ehUsuarioDuplicado, mascararTelefone, normalizarUsuario, validarTelefone, validarUsuario } from '../lib/perfil';
import { somenteDigitos } from '../lib/validacao';
import { supabase, mensagemErro } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { normalizar } from '../lib/texto';
import Feriados from '../components/admin/Feriados';
import Versoes from '../components/admin/Versoes';
import StatusBackup from '../components/admin/StatusBackup';
import NovoUsuario from '../components/admin/NovoUsuario';
import DialogoSenhaProvisoria from '../components/admin/DialogoSenhaProvisoria';
import Dialogo from '../components/Dialogo';
import { redefinirSenhaProvisoria } from '../lib/adminUsuarios';
import type { Cras, Papel, Perfil, TipoAtendimentoV5 } from '../lib/types';

type Aba = 'usuarios' | 'cras' | 'tipos' | 'feriados' | 'versoes';
type Notificar = (m: MensagemEstado) => void;

/* ---------------------------------- CRAS ---------------------------------- */

function LinhaCras({ cras, onSalvo, notificar }: { cras: Cras; onSalvo: () => void; notificar: Notificar }) {
  const [nome, setNome] = useState(cras.nome);
  const [salvando, setSalvando] = useState(false);
  const alterado = nome.trim() !== cras.nome;

  async function salvar(campos: Partial<Cras>) {
    setSalvando(true);
    const { error } = await supabase.from('cras').update(campos).eq('id', cras.id);
    setSalvando(false);
    if (error) notificar({ tipo: 'erro', texto: mensagemErro(error) });
    else {
      notificar({ tipo: 'sucesso', texto: 'CRAS atualizado.' });
      onSalvo();
    }
  }

  return (
    <tr className={cras.ativo ? '' : 'inativo'}>
      <td>
        <label className="sr-only" htmlFor={`cras-${cras.id}`}>Nome do CRAS</label>
        <input id={`cras-${cras.id}`} type="text" value={nome} maxLength={120} onChange={(e) => setNome(e.target.value)} />
      </td>
      <td>{cras.ativo ? 'Ativo' : 'Inativo'}</td>
      <td className="acoes-tabela">
        <button type="button" className="botao botao-pequeno botao-primario" disabled={!alterado || !nome.trim() || salvando} onClick={() => void salvar({ nome: nome.trim() })}>
          Salvar
        </button>
        <button type="button" className="botao botao-pequeno" disabled={salvando} onClick={() => void salvar({ ativo: !cras.ativo })}>
          {cras.ativo ? 'Desativar' : 'Ativar'}
        </button>
      </td>
    </tr>
  );
}

function AbaCras({ notificar }: { notificar: Notificar }) {
  const [lista, setLista] = useState<Cras[] | null>(null);
  const [novo, setNovo] = useState('');

  const carregar = useCallback(() => {
    listarCras(true).then(setLista).catch((e) => notificar({ tipo: 'erro', texto: mensagemErro(e) }));
  }, [notificar]);
  useEffect(carregar, [carregar]);

  async function adicionar(e: FormEvent) {
    e.preventDefault();
    if (!novo.trim()) return;
    const { error } = await supabase.from('cras').insert({ nome: novo.trim() });
    if (error) notificar({ tipo: 'erro', texto: mensagemErro(error) });
    else {
      setNovo('');
      notificar({ tipo: 'sucesso', texto: 'CRAS adicionado.' });
      carregar();
    }
  }

  return (
    <div>
      <form className="form-linha" onSubmit={adicionar}>
        <div className="campo">
          <label htmlFor="novo-cras">Novo CRAS</label>
          <input id="novo-cras" type="text" maxLength={120} required value={novo} onChange={(e) => setNovo(e.target.value)} placeholder="Nome do CRAS" />
        </div>
        <button type="submit" className="botao botao-primario">Adicionar</button>
      </form>
      {!lista ? (
        <Carregando />
      ) : (
        <div className="tabela-rolagem">
          <table className="tabela">
            <thead>
              <tr><th scope="col">Nome</th><th scope="col">Situação</th><th scope="col">Ações</th></tr>
            </thead>
            <tbody>
              {lista.map((c) => <LinhaCras key={`${c.id}-${c.nome}-${c.ativo}`} cras={c} onSalvo={carregar} notificar={notificar} />)}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/* ---------------------------------- Tipos --------------------------------- */

export const LIMITE_MARCADORES = 10;
export const LIMITE_TAM_MARCADOR = 30;

/** 'bpc, tsee' → ['BPC', 'TSEE'] (maiúsculas, sem repetição). O trigger do banco normaliza de novo. */
export function lerMarcadores(texto: string): string[] {
  return [...new Set(texto.split(/[,;]/).map((m) => m.trim().toUpperCase()).filter(Boolean))];
}

export function erroMarcadores(lista: string[]): string | null {
  if (lista.length > LIMITE_MARCADORES) return `No máximo ${LIMITE_MARCADORES} marcadores por tipo.`;
  if (lista.some((m) => m.length > LIMITE_TAM_MARCADOR)) return `Cada marcador deve ter até ${LIMITE_TAM_MARCADOR} caracteres.`;
  return null;
}

/** v5: lê os tipos com marcadores; se o banco ainda não tiver a coluna, cai para a lista sem marcadores. */
async function listarTiposComMarcadores(): Promise<{ lista: TipoAtendimentoV5[]; temMarcadores: boolean }> {
  const { data, error } = await supabase
    .from('tipos_atendimento')
    .select('id, grupo, descricao, ordem, ativo, marcadores')
    .order('grupo')
    .order('ordem')
    .order('descricao');
  if (!error) return { lista: (data ?? []) as TipoAtendimentoV5[], temMarcadores: true };
  return { lista: await listarTipos(true), temMarcadores: false };
}

function LinhaTipo({ tipo, onSalvo, notificar, temMarcadores }: { tipo: TipoAtendimentoV5; onSalvo: () => void; notificar: Notificar; temMarcadores: boolean }) {
  const [grupo, setGrupo] = useState(tipo.grupo);
  const [descricao, setDescricao] = useState(tipo.descricao);
  const [ordem, setOrdem] = useState(String(tipo.ordem));
  const [marcadores, setMarcadores] = useState((tipo.marcadores ?? []).join(', '));
  const [salvando, setSalvando] = useState(false);
  const listaMarcadores = lerMarcadores(marcadores);
  const erroMarc = erroMarcadores(listaMarcadores);
  const marcadoresAlterados = listaMarcadores.join(', ') !== (tipo.marcadores ?? []).join(', ');
  const alterado =
    grupo.trim() !== tipo.grupo || descricao.trim() !== tipo.descricao || Number(ordem) !== tipo.ordem || (temMarcadores && marcadoresAlterados);
  const valido = grupo.trim() !== '' && descricao.trim() !== '' && /^-?\d+$/.test(ordem) && !erroMarc;

  async function salvar(campos: Partial<TipoAtendimentoV5>) {
    setSalvando(true);
    const { error } = await supabase.from('tipos_atendimento').update(campos).eq('id', tipo.id);
    setSalvando(false);
    if (error) notificar({ tipo: 'erro', texto: mensagemErro(error) });
    else {
      notificar({ tipo: 'sucesso', texto: 'Tipo de atendimento atualizado.' });
      onSalvo();
    }
  }

  return (
    <tr className={tipo.ativo ? '' : 'inativo'}>
      <td>
        <label className="sr-only" htmlFor={`tg-${tipo.id}`}>Grupo</label>
        <input id={`tg-${tipo.id}`} type="text" list="lista-grupos" maxLength={80} value={grupo} onChange={(e) => setGrupo(e.target.value)} />
      </td>
      <td>
        <label className="sr-only" htmlFor={`td-${tipo.id}`}>Descrição</label>
        <input id={`td-${tipo.id}`} type="text" maxLength={200} value={descricao} onChange={(e) => setDescricao(e.target.value)} />
      </td>
      <td>
        <label className="sr-only" htmlFor={`to-${tipo.id}`}>Ordem</label>
        <input id={`to-${tipo.id}`} type="number" className="input-curto" value={ordem} onChange={(e) => setOrdem(e.target.value)} />
      </td>
      {temMarcadores && (
        <td>
          <label className="sr-only" htmlFor={`tm-${tipo.id}`}>Marcadores (separados por vírgula)</label>
          <input
            id={`tm-${tipo.id}`}
            type="text"
            maxLength={340}
            value={marcadores}
            placeholder="ex.: BPC"
            onChange={(e) => setMarcadores(e.target.value)}
            aria-invalid={!!erroMarc}
          />
          {erroMarc && <p className="erro-campo">{erroMarc}</p>}
        </td>
      )}
      <td>{tipo.ativo ? 'Ativo' : 'Inativo'}</td>
      <td className="acoes-tabela">
        <button
          type="button"
          className="botao botao-pequeno botao-primario"
          disabled={!alterado || !valido || salvando}
          onClick={() =>
            void salvar({
              grupo: grupo.trim(),
              descricao: descricao.trim(),
              ordem: Number(ordem),
              ...(temMarcadores && marcadoresAlterados ? { marcadores: listaMarcadores } : {}),
            })
          }
        >
          Salvar
        </button>
        <button type="button" className="botao botao-pequeno" disabled={salvando} onClick={() => void salvar({ ativo: !tipo.ativo })}>
          {tipo.ativo ? 'Desativar' : 'Ativar'}
        </button>
      </td>
    </tr>
  );
}

function AbaTipos({ notificar }: { notificar: Notificar }) {
  const [lista, setLista] = useState<TipoAtendimentoV5[] | null>(null);
  const [temMarcadores, setTemMarcadores] = useState(false);
  const [busca, setBusca] = useState('');
  const [novo, setNovo] = useState({ grupo: '', descricao: '', ordem: '0' });

  const carregar = useCallback(() => {
    listarTiposComMarcadores()
      .then((r) => {
        setLista(r.lista);
        setTemMarcadores(r.temMarcadores);
      })
      .catch((e) => notificar({ tipo: 'erro', texto: mensagemErro(e) }));
  }, [notificar]);
  useEffect(carregar, [carregar]);

  const grupos = useMemo(() => [...new Set((lista ?? []).map((t) => t.grupo))].sort(), [lista]);
  const filtrada = useMemo(() => {
    const termo = normalizar(busca);
    return (lista ?? []).filter((t) => !termo || normalizar(`${t.grupo} ${t.descricao}`).includes(termo));
  }, [lista, busca]);

  async function adicionar(e: FormEvent) {
    e.preventDefault();
    const grupo = novo.grupo.trim();
    const descricao = novo.descricao.trim();
    if (!grupo || !descricao) return;
    const { error } = await supabase.from('tipos_atendimento').insert({ grupo, descricao, ordem: Number(novo.ordem) || 0 });
    if (error) notificar({ tipo: 'erro', texto: mensagemErro(error) });
    else {
      setNovo({ grupo, descricao: '', ordem: '0' });
      notificar({ tipo: 'sucesso', texto: 'Tipo de atendimento adicionado.' });
      carregar();
    }
  }

  return (
    <div>
      <datalist id="lista-grupos">
        {grupos.map((g) => <option key={g} value={g} />)}
      </datalist>
      <form className="form-linha" onSubmit={adicionar}>
        <div className="campo">
          <label htmlFor="nt-grupo">Grupo</label>
          <input id="nt-grupo" type="text" list="lista-grupos" required maxLength={80} value={novo.grupo} onChange={(e) => setNovo({ ...novo, grupo: e.target.value })} placeholder="ex.: INCLUSÃO" />
        </div>
        <div className="campo campo-largo">
          <label htmlFor="nt-desc">Descrição</label>
          <input id="nt-desc" type="text" required maxLength={200} value={novo.descricao} onChange={(e) => setNovo({ ...novo, descricao: e.target.value })} placeholder="ex.: INCLUSÃO - FAMÍLIA DE BAIXA RENDA" />
        </div>
        <div className="campo">
          <label htmlFor="nt-ordem">Ordem</label>
          <input id="nt-ordem" type="number" className="input-curto" value={novo.ordem} onChange={(e) => setNovo({ ...novo, ordem: e.target.value })} />
        </div>
        <button type="submit" className="botao botao-primario">Adicionar</button>
      </form>
      {temMarcadores && (
        <p className="texto-pequeno texto-suave">
          Marcadores destacam linhas no Relatório Mensal (ex.: BPC, TSEE, DECLARAÇÃO). Separe por vírgula; até {LIMITE_MARCADORES} por tipo.
        </p>
      )}
      <div className="campo campo-medio">
        <label htmlFor="busca-admin-tipos">Filtrar</label>
        <input id="busca-admin-tipos" type="search" value={busca} onChange={(e) => setBusca(e.target.value)} />
      </div>
      {!lista ? (
        <Carregando />
      ) : (
        <div className="tabela-rolagem">
          <table className="tabela">
            <thead>
              <tr><th scope="col">Grupo</th><th scope="col">Descrição</th><th scope="col">Ordem</th>{temMarcadores && <th scope="col">Marcadores</th>}<th scope="col">Situação</th><th scope="col">Ações</th></tr>
            </thead>
            <tbody>
              {filtrada.map((t) => (
                <LinhaTipo key={`${t.id}-${t.grupo}-${t.descricao}-${t.ordem}-${t.ativo}-${(t.marcadores ?? []).join(',')}`} tipo={t} onSalvo={carregar} notificar={notificar} temMarcadores={temMarcadores} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/* --------------------------------- Usuários -------------------------------- */

const PAPEIS: { valor: Papel; rotulo: string }[] = [
  { valor: 'funcionario', rotulo: 'Funcionário(a)' },
  { valor: 'coordenador', rotulo: 'Coordenador(a)' },
  { valor: 'admin', rotulo: 'Administrador(a)' },
];

function CartaoUsuario({
  p,
  cras,
  euMesmo,
  onSalvo,
  notificar,
  onRedefinir,
}: {
  p: Perfil;
  cras: Cras[];
  euMesmo: boolean;
  onSalvo: () => void;
  notificar: Notificar;
  onRedefinir: (p: Perfil) => void;
}) {
  const [nome, setNome] = useState(p.nome);
  const [usuario, setUsuario] = useState(p.usuario ?? '');
  const [telefone, setTelefone] = useState(mascararTelefone(p.telefone));
  const [papel, setPapel] = useState<Papel>(p.papel);
  const [crasId, setCrasId] = useState(p.cras_id ?? '');
  const [ativo, setAtivo] = useState(p.ativo);
  const [salvando, setSalvando] = useState(false);
  const usuarioNorm = normalizarUsuario(usuario);
  const telDigitos = somenteDigitos(telefone);
  const alterado =
    nome.trim() !== p.nome ||
    (usuarioNorm || null) !== (p.usuario ?? null) ||
    (telDigitos || null) !== (p.telefone ?? null) ||
    papel !== p.papel ||
    (crasId || null) !== p.cras_id ||
    ativo !== p.ativo;

  async function salvar() {
    if (!nome.trim()) {
      notificar({ tipo: 'erro', texto: 'O nome não pode ficar vazio.' });
      return;
    }
    const erro = validarUsuario(usuarioNorm) ?? validarTelefone(telDigitos);
    if (erro) {
      notificar({ tipo: 'erro', texto: `${nome.trim()}: ${erro}` });
      return;
    }
    setSalvando(true);
    try {
      await atualizarPerfil(p.id, {
        nome: nome.trim(),
        usuario: usuarioNorm || null,
        telefone: telDigitos || null,
        papel,
        cras_id: crasId || null,
        ativo,
      });
      notificar({ tipo: 'sucesso', texto: `Usuário ${nome.trim()} atualizado.` });
      onSalvo();
    } catch (error) {
      notificar({ tipo: 'erro', texto: ehUsuarioDuplicado(error) ? MSG_USUARIO_DUPLICADO : mensagemErro(error) });
    } finally {
      setSalvando(false);
    }
  }

  return (
    <li className={`cartao-usuario${p.ativo ? '' : ' inativo'}`} aria-labelledby={`titulo-u-${p.id}`}>
      <div className="cartao-usuario-topo">
        <EditorFoto uid={p.id} nome={p.nome} avatarPath={p.avatar_path} tamanho="m" notificar={notificar} onAlterado={onSalvo} />
        <div className="cartao-usuario-id">
          <h3 id={`titulo-u-${p.id}`} className="cartao-usuario-nome">{p.nome}</h3>
          <div className="texto-suave texto-pequeno texto-quebra">{p.email}</div>
          {!p.cras_id && <span className="badge badge-pendente">Sem CRAS</span>}
          {!p.ativo && <span className="badge badge-cancelada">Inativo</span>}
        </div>
      </div>
      <div className="cartao-usuario-campos">
        <div className="campo">
          <label htmlFor={`un-${p.id}`}>Nome</label>
          <input id={`un-${p.id}`} type="text" maxLength={120} value={nome} onChange={(e) => setNome(e.target.value)} />
        </div>
        <div className="campo">
          <label htmlFor={`uu-${p.id}`}>Nome de usuário</label>
          <input
            id={`uu-${p.id}`}
            type="text"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={31}
            placeholder="ex.: maria.silva"
            value={usuario}
            onChange={(e) => setUsuario(normalizarUsuario(e.target.value).replace(/\s+/g, ''))}
          />
        </div>
        <div className="campo">
          <label htmlFor={`ut-${p.id}`}>Telefone</label>
          <input
            id={`ut-${p.id}`}
            type="tel"
            inputMode="numeric"
            maxLength={15}
            placeholder="(88) 99999-9999"
            value={telefone}
            onChange={(e) => setTelefone(mascararTelefone(e.target.value))}
          />
        </div>
        <div className="campo">
          <label htmlFor={`up-${p.id}`}>Papel</label>
          <select id={`up-${p.id}`} value={papel} disabled={euMesmo} onChange={(e) => setPapel(e.target.value as Papel)}>
            {PAPEIS.map((x) => <option key={x.valor} value={x.valor}>{x.rotulo}</option>)}
          </select>
        </div>
        <div className="campo">
          <label htmlFor={`uc-${p.id}`}>CRAS</label>
          <select id={`uc-${p.id}`} value={crasId} onChange={(e) => setCrasId(e.target.value)}>
            <option value="">— sem CRAS (bloqueado) —</option>
            {cras.map((c) => <option key={c.id} value={c.id}>{c.nome}{c.ativo ? '' : ' (inativo)'}</option>)}
          </select>
        </div>
      </div>
      <div className="cartao-usuario-rodape">
        <label className="check-inline">
          <input type="checkbox" checked={ativo} disabled={euMesmo} onChange={(e) => setAtivo(e.target.checked)} />
          <span>Ativo</span>
        </label>
        <div className="cartao-usuario-botoes">
          {p.ativo && !euMesmo && (
            <button type="button" className="botao botao-pequeno" onClick={() => onRedefinir(p)}>
              Gerar nova senha provisória
            </button>
          )}
          <button type="button" className="botao botao-pequeno botao-primario" disabled={!alterado || salvando} onClick={() => void salvar()}>
            {salvando ? 'Salvando…' : 'Salvar'}
          </button>
        </div>
      </div>
    </li>
  );
}

function AbaUsuarios({ notificar }: { notificar: Notificar }) {
  const { perfil, recarregarPerfil } = useAuth();
  const [lista, setLista] = useState<Perfil[] | null>(null);
  const [cras, setCras] = useState<Cras[]>([]);
  const [busca, setBusca] = useState('');
  const [somentePendentes, setSomentePendentes] = useState(false);
  const [criando, setCriando] = useState(false);
  const [confirmar, setConfirmar] = useState<Perfil | null>(null);
  const [redefinindo, setRedefinindo] = useState(false);
  // Senha provisória: só neste estado local, descartada ao fechar o diálogo.
  const [senhaExibida, setSenhaExibida] = useState<{ nome: string; senha: string; titulo: string } | null>(null);

  const carregar = useCallback(() => {
    Promise.all([listarPerfis(), listarCras(true)])
      .then(([p, c]) => {
        setLista(p);
        setCras(c);
      })
      .catch((e) => notificar({ tipo: 'erro', texto: mensagemErro(e) }));
  }, [notificar]);
  useEffect(carregar, [carregar]);

  const filtrada = useMemo(() => {
    const termo = normalizar(busca);
    return (lista ?? []).filter(
      (p) =>
        (!somentePendentes || !p.cras_id) &&
        (!termo || normalizar(`${p.nome} ${p.email ?? ''} ${p.usuario ?? ''}`).includes(termo)),
    );
  }, [lista, busca, somentePendentes]);

  async function redefinir() {
    if (!confirmar) return;
    const alvo = confirmar;
    setRedefinindo(true);
    const r = await redefinirSenhaProvisoria(alvo.id);
    setRedefinindo(false);
    setConfirmar(null);
    if (!r.ok) {
      notificar({ tipo: 'erro', texto: r.erro });
      return;
    }
    notificar({ tipo: 'sucesso', texto: `Nova senha provisória gerada para ${alvo.nome}.` });
    setSenhaExibida({ nome: alvo.nome, senha: r.dados.senha_provisoria, titulo: 'Nova senha provisória' });
    carregar();
  }

  return (
    <div>
      <div className="acoes">
        {!criando && (
          <button type="button" className="botao botao-primario" onClick={() => setCriando(true)}>
            Novo usuário
          </button>
        )}
      </div>
      {criando && (
        <NovoUsuario
          cras={cras}
          onCancelar={() => setCriando(false)}
          onCriado={(nome, senha) => {
            setCriando(false);
            notificar({ tipo: 'sucesso', texto: `Usuário ${nome} criado.` });
            setSenhaExibida({ nome, senha, titulo: 'Usuário criado: senha provisória' });
            carregar();
          }}
        />
      )}
      {confirmar && (
        <Dialogo
          titulo="Gerar nova senha provisória?"
          onFechar={() => {
            if (!redefinindo) setConfirmar(null);
          }}
          descricaoId="desc-redefinir"
          papel="alertdialog"
        >
          <p id="desc-redefinir">
            Será gerada uma nova senha provisória para <strong>{confirmar.nome}</strong>. A senha atual deixa de valer,{' '}
            <strong>todas as sessões abertas dessa pessoa serão encerradas</strong> e ela precisará definir uma nova senha no próximo acesso.
          </p>
          <div className="acoes">
            <button type="button" className="botao botao-perigo" disabled={redefinindo} onClick={() => void redefinir()}>
              {redefinindo ? 'Gerando…' : 'Gerar nova senha'}
            </button>
            <button type="button" className="botao" data-foco-inicial disabled={redefinindo} onClick={() => setConfirmar(null)}>
              Cancelar
            </button>
          </div>
        </Dialogo>
      )}
      {senhaExibida && (
        <DialogoSenhaProvisoria
          nome={senhaExibida.nome}
          senha={senhaExibida.senha}
          titulo={senhaExibida.titulo}
          onFechar={() => setSenhaExibida(null)}
        />
      )}
      <p className="texto-suave texto-pequeno">
        Também é possível criar usuários no painel do Supabase (<em>Authentication → Users → Add user</em>): eles aparecem
        aqui como “sem CRAS” até você definir papel e CRAS e clicar em Salvar.
      </p>
      <div className="filtros">
        <div className="campo campo-medio">
          <label htmlFor="busca-usuarios">Buscar por nome, e-mail ou usuário</label>
          <input id="busca-usuarios" type="search" value={busca} onChange={(e) => setBusca(e.target.value)} />
        </div>
        <label className="check-inline">
          <input type="checkbox" checked={somentePendentes} onChange={(e) => setSomentePendentes(e.target.checked)} />
          <span>Somente aguardando liberação (sem CRAS)</span>
        </label>
      </div>
      {!lista ? (
        <Carregando />
      ) : (
        <ul className="lista-usuarios" aria-label="Usuários">
              {filtrada.map((p) => (
                <CartaoUsuario
                  key={`${p.id}-${p.nome}-${p.papel}-${p.cras_id}-${p.ativo}-${p.usuario}-${p.telefone}-${p.avatar_path}`}
                  p={p}
                  cras={cras}
                  euMesmo={p.id === perfil?.id}
                  onSalvo={() => {
                    carregar();
                    if (p.id === perfil?.id) void recarregarPerfil();
                  }}
                  notificar={notificar}
                  onRedefinir={setConfirmar}
                />
              ))}
        </ul>
      )}
      {lista && filtrada.length === 0 && <p className="vazio">Nenhum usuário encontrado.</p>}
      <p className="texto-suave texto-pequeno">Por segurança, você não pode alterar o próprio papel nem se desativar.</p>
    </div>
  );
}

/* ---------------------------------- Página --------------------------------- */

export default function Administracao() {
  const [aba, setAba] = useState<Aba>('usuarios');
  const [msg, setMsg] = useState<MensagemEstado | null>(null);
  const notificar = useCallback<Notificar>((m) => setMsg(m), []);

  const abas: { id: Aba; rotulo: string }[] = [
    { id: 'usuarios', rotulo: 'Usuários' },
    { id: 'cras', rotulo: 'CRAS' },
    { id: 'tipos', rotulo: 'Tipos de atendimento' },
    { id: 'feriados', rotulo: 'Feriados' },
    { id: 'versoes', rotulo: 'Versões' },
  ];

  return (
    <section className="cartao" aria-labelledby="titulo-admin">
      <h2 id="titulo-admin">Administração</h2>
      <StatusBackup />
      <div className="abas" role="tablist" aria-label="Seções da administração">
        {abas.map((a) => (
          <button
            key={a.id}
            type="button"
            role="tab"
            id={`aba-${a.id}`}
            aria-selected={aba === a.id}
            aria-controls={`painel-${a.id}`}
            className={aba === a.id ? 'aba ativa' : 'aba'}
            onClick={() => { setAba(a.id); setMsg(null); }}
          >
            {a.rotulo}
          </button>
        ))}
      </div>
      <Mensagem msg={msg} onFechar={() => setMsg(null)} />
      <div role="tabpanel" id={`painel-${aba}`} aria-labelledby={`aba-${aba}`}>
        {aba === 'usuarios' && <AbaUsuarios notificar={notificar} />}
        {aba === 'cras' && <AbaCras notificar={notificar} />}
        {aba === 'tipos' && <AbaTipos notificar={notificar} />}
        {aba === 'feriados' && <Feriados notificar={notificar} />}
        {aba === 'versoes' && <Versoes notificar={notificar} />}
      </div>
    </section>
  );
}
