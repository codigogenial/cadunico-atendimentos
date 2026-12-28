import { useNavigate } from 'react-router-dom';
import FormAtendimento from '../components/FormAtendimento';
import { useAuth } from '../lib/auth';
import Saudacao from '../components/Saudacao';

export default function NovoAtendimento() {
  const navigate = useNavigate();
  const { perfil } = useAuth();
  return (
    <>
    <Saudacao />
    <section className="cartao" aria-labelledby="titulo-novo">
      <h2 id="titulo-novo">Novo atendimento</h2>
      <p className="texto-suave">Campos com <span className="obrigatorio">*</span> são obrigatórios.</p>
      <FormAtendimento
        inicial={null}
        usuarioId={perfil?.id ?? null}
        onSalvo={(_id, novo) => {
          if (!novo) navigate('/meus', { state: { aviso: 'Atendimento salvo com sucesso.' } });
        }}
      />
    </section>
    </>
  );
}
