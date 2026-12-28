import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import FormAtendimento from '../components/FormAtendimento';
import Carregando from '../components/Carregando';
import Mensagem from '../components/Mensagem';
import { excluirAtendimento, obterAtendimento } from '../lib/dados';
import { mensagemErro } from '../lib/supabase';
import { ehAdmin, useAuth } from '../lib/auth';
import { formatarDataHora } from '../lib/datas';
import { formatarDuracao } from '../lib/duracao';
import type { AtendimentoDetalhado } from '../lib/types';

/** Edição direta de atendimento — SOMENTE admin (a rota nem existe para os demais papéis). */
export default function EditarAtendimento() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { perfil } = useAuth();
  const [atendimento, setAtendimento] = useState<AtendimentoDetalhado | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(true);
  const admin = ehAdmin(perfil);
  const [excluindo, setExcluindo] = useState(false);

  async function excluir() {
    if (!atendimento) return;
    if (!window.confirm(`Excluir DEFINITIVAMENTE o atendimento de ${atendimento.nome_rf}? Esta ação não pode ser desfeita.`)) return;
    setExcluindo(true);
    setErro(null);
    try {
      await excluirAtendimento(atendimento.id);
      navigate('/meus', { state: { aviso: 'Atendimento excluído.', data: atendimento.data } });
    } catch (e) {
      setErro(`Não foi possível excluir. ${mensagemErro(e)}`);
      setExcluindo(false);
    }
  }

  useEffect(() => {
    if (!id || !admin) {
      setCarregando(false);
      return;
    }
    let ativo = true;
    obterAtendimento(id)
      .then((a) => {
        if (!ativo) return;
        if (!a) setErro('Atendimento não encontrado.');
        setAtendimento(a);
      })
      .catch((e) => ativo && setErro(mensagemErro(e)))
      .finally(() => ativo && setCarregando(false));
    return () => {
      ativo = false;
    };
  }, [id, admin]);

  if (carregando) return <Carregando />;

  return (
    <section className="cartao" aria-labelledby="titulo-editar">
      <h2 id="titulo-editar">Editar atendimento</h2>
      {!admin && (
        <Mensagem msg={{ tipo: 'info', texto: 'Somente administradores alteram atendimentos já salvos. Use "Solicitar correção" em Meus atendimentos.' }} />
      )}
      {erro && <Mensagem msg={{ tipo: 'erro', texto: erro }} />}
      {admin && atendimento && (
        <>
          {atendimento.duracao_segundos !== null && (
            <p className="texto-suave texto-pequeno">
              Tempo registrado: {formatarDuracao(atendimento.duracao_segundos)}
              {atendimento.inicio_em ? ` (início ${formatarDataHora(atendimento.inicio_em)}` : ''}
              {atendimento.fim_em ? `, fim ${formatarDataHora(atendimento.fim_em)})` : atendimento.inicio_em ? ')' : ''}
            </p>
          )}
          <FormAtendimento
            inicial={atendimento}
            onSalvo={() => navigate('/meus', { state: { aviso: 'Atendimento atualizado com sucesso.', data: atendimento.data } })}
            onCancelar={() => navigate(-1)}
          />
          <div className="zona-perigo">
            <button type="button" className="botao botao-perigo" onClick={() => void excluir()} disabled={excluindo}>
              {excluindo ? 'Excluindo…' : 'Excluir atendimento'}
            </button>
          </div>
        </>
      )}
      {(!admin || !atendimento) && (
        <p><Link to="/meus">Voltar para Meus atendimentos</Link></p>
      )}
    </section>
  );
}
