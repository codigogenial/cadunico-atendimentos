import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';
import type { Perfil } from './types';
import { retornoAuth } from './capturaHash';

interface EstadoAuth {
  carregando: boolean;
  session: Session | null;
  perfil: Perfil | null;
  crasNome: string | null;
  erroPerfil: string | null;
  /** true enquanto o usuário veio de um link de redefinição de senha. */
  recuperacaoSenha: boolean;
  concluirRecuperacao: () => void;
  recarregarPerfil: () => Promise<void>;
  /** v5.1: após concluir a troca obrigatória, desliga trocar_senha no perfil em memória. */
  marcarSenhaTrocada: () => void;
  sair: () => Promise<void>;
}

const AuthContext = createContext<EstadoAuth | null>(null);

const COLUNAS_PERFIL = 'id, nome, email, cras_id, papel, ativo, created_at, telefone, usuario, avatar_path';

/** Erro do PostgREST para coluna inexistente (banco sem a migration v5.1). */
export function colunaAusente(e: { code?: string; message?: string } | null): boolean {
  if (!e) return false;
  return e.code === '42703' || e.code === 'PGRST204' || /trocar_senha/i.test(e.message ?? '');
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [carregandoSessao, setCarregandoSessao] = useState(true);
  const [perfil, setPerfil] = useState<Perfil | null>(null);
  const [crasNome, setCrasNome] = useState<string | null>(null);
  const [carregandoPerfil, setCarregandoPerfil] = useState(false);
  const [erroPerfil, setErroPerfil] = useState<string | null>(null);
  const [perfilDe, setPerfilDe] = useState<string | null>(null);
  const [recuperacaoSenha, setRecuperacaoSenha] = useState(retornoAuth.recuperacao);

  useEffect(() => {
    let ativo = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!ativo) return;
      setSession(data.session);
      setCarregandoSessao(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((evento, novaSessao) => {
      if (evento === 'PASSWORD_RECOVERY') setRecuperacaoSenha(true);
      if (evento === 'SIGNED_OUT') setRecuperacaoSenha(false);
      setSession(novaSessao);
      setCarregandoSessao(false);
    });
    return () => {
      ativo = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const userId = session?.user.id ?? null;

  /**
   * silencioso: recarga após salvar o perfil/foto. Não liga o 'carregando' global (que trocaria
   * o app inteiro pela tela de carregamento, desmontando a página e perdendo a mensagem de sucesso)
   * e, se falhar, mantém o perfil atual em vez de derrubar a sessão para a tela de erro.
   */
  const carregarPerfil = useCallback(async (uid: string | null, silencioso = false) => {
    if (!uid) {
      setPerfil(null);
      setCrasNome(null);
      setPerfilDe(null);
      return;
    }
    if (!silencioso) {
      setCarregandoPerfil(true);
      setErroPerfil(null);
    }
    const consultar = (colunas: string) => supabase.from('perfis').select(colunas).eq('id', uid).maybeSingle();
    let { data, error } = await consultar(`${COLUNAS_PERFIL}, trocar_senha, cras(nome)`);
    // Banco anterior à v5.1 (sem a coluna trocar_senha): consulta de novo sem ela (= false).
    if (error && colunaAusente(error)) ({ data, error } = await consultar(`${COLUNAS_PERFIL}, cras(nome)`));
    if (error && silencioso) {
      return;
    } else if (error) {
      setErroPerfil('Não foi possível carregar seu perfil. Tente novamente.');
      setPerfil(null);
      setCrasNome(null);
    } else if (data) {
      const { cras, ...resto } = data as unknown as Perfil & { cras: { nome: string } | { nome: string }[] | null };
      const c = Array.isArray(cras) ? cras[0] : cras;
      setPerfil({ ...resto, trocar_senha: resto.trocar_senha === true });
      setCrasNome(c?.nome ?? null);
    } else if (!silencioso) {
      setPerfil(null);
      setCrasNome(null);
    }
    setPerfilDe(uid);
    setCarregandoPerfil(false);
  }, []);

  useEffect(() => {
    void carregarPerfil(userId);
  }, [userId, carregarPerfil]);

  const recarregarPerfil = useCallback(() => carregarPerfil(userId, true), [carregarPerfil, userId]);

  const sair = useCallback(async () => {
    await supabase.auth.signOut();
    setPerfil(null);
    setCrasNome(null);
    setRecuperacaoSenha(false);
  }, []);

  const valor = useMemo<EstadoAuth>(
    () => ({
      carregando: carregandoSessao || carregandoPerfil || (userId !== null && perfilDe !== userId),
      session,
      perfil,
      crasNome,
      erroPerfil,
      recuperacaoSenha,
      concluirRecuperacao: () => setRecuperacaoSenha(false),
      recarregarPerfil,
      marcarSenhaTrocada: () => setPerfil((p) => (p ? { ...p, trocar_senha: false } : p)),
      sair,
    }),
    [carregandoSessao, carregandoPerfil, userId, perfilDe, session, perfil, crasNome, erroPerfil, recuperacaoSenha, recarregarPerfil, sair],
  );

  return <AuthContext.Provider value={valor}>{children}</AuthContext.Provider>;
}

export function useAuth(): EstadoAuth {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth fora do AuthProvider');
  return ctx;
}

export function podeVerPainel(perfil: Perfil | null): boolean {
  return perfil?.papel === 'coordenador' || perfil?.papel === 'admin';
}

export function ehAdmin(perfil: Perfil | null): boolean {
  return perfil?.papel === 'admin';
}
