// capturaHash precisa ser o primeiro import (lê o retorno do link de e-mail antes do supabase-js).
import { retornoAuth } from './lib/capturaHash';
import './lib/temaInicial';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { supabase, supabaseConfigurado } from './lib/supabase';
import App from './App';
import './styles.css';

async function iniciar() {
  if (supabaseConfigurado && (retornoAuth.temTokens || retornoAuth.erro)) {
    // Aguarda o supabase-js consumir os tokens do fragmento (#access_token=...).
    await supabase.auth.getSession();
    const destino = retornoAuth.recuperacao ? '#/redefinir-senha' : retornoAuth.erro ? '#/login' : '#/';
    window.history.replaceState(null, '', window.location.pathname + window.location.search + destino);
  }
  const raiz = document.getElementById('root');
  if (!raiz) return;
  createRoot(raiz).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

void iniciar();
