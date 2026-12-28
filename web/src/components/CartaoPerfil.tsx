import { useAuth } from '../lib/auth';
import { useResumoHoje } from '../lib/resumoHoje';
import { formatarDuracao } from '../lib/duracao';
import { Link } from 'react-router-dom';
import Avatar from './Avatar';
import { mascararTelefone } from '../lib/perfil';

export const ROTULO_PAPEL = { funcionario: 'Funcionário(a)', coordenador: 'Coordenação', admin: 'Administrador(a)' } as const;

/** Cartão lateral (telas largas): foto (ou iniciais), @usuário, telefone, papel, CRAS e resumo do dia. */
export default function CartaoPerfil() {
  const { perfil, crasNome } = useAuth();
  const resumo = useResumoHoje();
  if (!perfil) return null;
  return (
    <div className="cartao cartao-perfil">
      <Link to="/perfil" className="perfil-link" title="Abrir meu perfil">
        <Avatar nome={perfil.nome} path={perfil.avatar_path} tamanho="g" decorativo />
        <span className="perfil-nome">{perfil.nome}</span>
        <span className="sr-only"> — abrir meu perfil</span>
      </Link>
      {perfil.usuario && <p className="perfil-usuario">@{perfil.usuario}</p>}
      {perfil.telefone && <p className="perfil-telefone">{mascararTelefone(perfil.telefone)}</p>}
      <p className="perfil-papel">{ROTULO_PAPEL[perfil.papel]}</p>
      {crasNome && <p className="perfil-cras">{crasNome}</p>}
      <span className={perfil.ativo ? 'badge badge-ativo' : 'badge badge-cancelada'}>{perfil.ativo ? 'ATIVO' : 'INATIVO'}</span>
      <h2 className="perfil-subtitulo">Resumo de hoje</h2>
      <dl className="perfil-resumo">
        <div>
          <dt>Atendimentos</dt>
          <dd>{resumo.carregado ? resumo.quantidade : '—'}</dd>
        </div>
        <div>
          <dt>Tempo total</dt>
          <dd>{resumo.carregado ? formatarDuracao(resumo.segundos) : '—'}</dd>
        </div>
      </dl>
    </div>
  );
}
