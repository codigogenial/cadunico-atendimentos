import { lazy, Suspense } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { supabaseConfigurado } from './lib/supabase';
import { AuthProvider, ehAdmin, podeVerPainel, useAuth } from './lib/auth';
import Layout from './components/Layout';
import ConfiguracaoAusente from './pages/ConfiguracaoAusente';
import Login from './pages/Login';
import RedefinirSenha from './pages/RedefinirSenha';
import Aguardando from './pages/Aguardando';
import NovoAtendimento from './pages/NovoAtendimento';
import EditarAtendimento from './pages/EditarAtendimento';
import MeusAtendimentos from './pages/MeusAtendimentos';
import MinhasSolicitacoes from './pages/MinhasSolicitacoes';
import Carregando from './components/Carregando';

const Painel = lazy(() => import('./pages/Painel'));
const Administracao = lazy(() => import('./pages/Administracao'));
const Correcoes = lazy(() => import('./pages/Correcoes'));
const MeuPerfil = lazy(() => import('./pages/MeuPerfil'));
const Gestao = lazy(() => import('./pages/Gestao'));
const RelatorioGestao = lazy(() => import('./pages/RelatorioGestao'));

function Rotas() {
  const { carregando, session, perfil, recuperacaoSenha, erroPerfil } = useAuth();

  if (carregando) return <Carregando texto="Carregando…" telaCheia />;

  if (recuperacaoSenha) {
    return (
      <Routes>
        <Route path="*" element={<RedefinirSenha />} />
      </Routes>
    );
  }

  if (!session) {
    return (
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  // Admin sem CRAS continua liberado: do contrário, um admin promovido sem CRAS (ou que
  // removeu o próprio CRAS na Administração) ficaria preso em "aguardando liberação".
  const liberado = !!perfil && perfil.ativo && (!!perfil.cras_id || perfil.papel === 'admin');
  if (!liberado) {
    return (
      <Routes>
        <Route path="/redefinir-senha" element={<RedefinirSenha />} />
        <Route path="*" element={<Aguardando erro={erroPerfil} />} />
      </Routes>
    );
  }

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<Navigate to="/novo" replace />} />
        <Route path="/novo" element={<NovoAtendimento />} />
        <Route path="/meus" element={<MeusAtendimentos />} />
        <Route path="/solicitacoes" element={<MinhasSolicitacoes />} />
        <Route path="/redefinir-senha" element={<RedefinirSenha />} />
        <Route path="/perfil" element={<Suspense fallback={<Carregando />}><MeuPerfil /></Suspense>} />
        {podeVerPainel(perfil) && <Route path="/painel" element={<Suspense fallback={<Carregando />}><Painel /></Suspense>} />}
        {podeVerPainel(perfil) && <Route path="/gestao" element={<Suspense fallback={<Carregando />}><Gestao /></Suspense>} />}
        {podeVerPainel(perfil) && <Route path="/gestao/relatorio" element={<Suspense fallback={<Carregando />}><RelatorioGestao /></Suspense>} />}
        {/* Edição direta de atendimento salvo: somente admin (v2). */}
        {ehAdmin(perfil) && <Route path="/atendimento/:id" element={<EditarAtendimento />} />}
        {ehAdmin(perfil) && <Route path="/correcoes" element={<Suspense fallback={<Carregando />}><Correcoes /></Suspense>} />}
        {ehAdmin(perfil) && <Route path="/admin" element={<Suspense fallback={<Carregando />}><Administracao /></Suspense>} />}
        <Route path="*" element={<Navigate to="/novo" replace />} />
      </Route>
    </Routes>
  );
}

export default function App() {
  if (!supabaseConfigurado) return <ConfiguracaoAusente />;
  return (
    <HashRouter>
      <AuthProvider>
        <Rotas />
      </AuthProvider>
    </HashRouter>
  );
}
