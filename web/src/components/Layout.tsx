import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { ehAdmin, podeVerPainel, useAuth } from '../lib/auth';
import { EVENTO_CORRECOES, contarCorrecoesPendentes, resumoDoDia } from '../lib/dados';
import { EVENTO_ATENDIMENTO_SALVO, ResumoHojeContext, type ResumoHoje } from '../lib/resumoHoje';
import { hojeISO } from '../lib/datas';
import BotaoTema from './BotaoTema';
import CartaoPerfil from './CartaoPerfil';
import Avatar from './Avatar';
import AvisoNovidades from './AvisoNovidades';
import { EVENTO_CONTADOR_MELHORIAS, obterContador } from '../lib/contadorMelhorias';
import {
  IconeAlvo,
  IconeCaixa,
  IconeChave,
  IconeCorrecao,
  IconeEngrenagem,
  IconeEstrela,
  IconeLampada,
  IconeFechar,
  IconeGrafico,
  IconeLista,
  IconeMais,
  IconeMenu,
  IconeSair,
  IconeUsuario,
} from './Icones';

const CHAVE_RECOLHIDA = 'apontamento:menu-recolhido';
const CONSULTA_CELULAR = '(max-width: 900px)';

/** Contador de correções pendentes (admin). Atualiza ao navegar e quando uma solicitação muda. */
function usePendentes(ativo: boolean): number {
  const { pathname } = useLocation();
  const [total, setTotal] = useState(0);
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    if (!ativo) return;
    const aoMudar = () => setVersao((v) => v + 1);
    window.addEventListener(EVENTO_CORRECOES, aoMudar);
    return () => window.removeEventListener(EVENTO_CORRECOES, aoMudar);
  }, [ativo]);

  useEffect(() => {
    if (!ativo) return;
    let vivo = true;
    contarCorrecoesPendentes()
      .then((n) => vivo && setTotal(n))
      .catch(() => vivo && setTotal(0));
    return () => {
      vivo = false;
    };
  }, [ativo, pathname, versao]);

  return ativo ? total : 0;
}

/**
 * Contador do menu Melhorias (nao_lidas + recebidas): consultado no login e a cada troca de rota,
 * com cache de 60 s em lib/melhorias (sem polling contínuo). Ações locais invalidam o cache.
 */
function useContadorMelhorias(usuarioId: string | null | undefined): number {
  const { pathname } = useLocation();
  const [total, setTotal] = useState(0);
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    const aoMudar = () => setVersao((v) => v + 1);
    window.addEventListener(EVENTO_CONTADOR_MELHORIAS, aoMudar);
    return () => window.removeEventListener(EVENTO_CONTADOR_MELHORIAS, aoMudar);
  }, []);

  useEffect(() => {
    if (!usuarioId) return;
    let vivo = true;
    obterContador().then((n) => vivo && setTotal(n));
    return () => {
      vivo = false;
    };
  }, [usuarioId, pathname, versao]);

  return total;
}

/** Resumo do dia do usuário (quantidade e tempo). Atualiza ao navegar e ao salvar atendimento. */
function useResumoDoDia(usuarioId: string | null | undefined): ResumoHoje {
  const { pathname } = useLocation();
  const [resumo, setResumo] = useState<ResumoHoje>({ quantidade: 0, segundos: 0, carregado: false });
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    const aoSalvar = () => setVersao((v) => v + 1);
    window.addEventListener(EVENTO_ATENDIMENTO_SALVO, aoSalvar);
    return () => window.removeEventListener(EVENTO_ATENDIMENTO_SALVO, aoSalvar);
  }, []);

  useEffect(() => {
    if (!usuarioId) return;
    let vivo = true;
    resumoDoDia(usuarioId, hojeISO())
      .then((r) => vivo && setResumo({ ...r, carregado: true }))
      .catch(() => vivo && setResumo((r) => ({ ...r, carregado: false })));
    return () => {
      vivo = false;
    };
  }, [usuarioId, pathname, versao]);

  return resumo;
}

/** P16: telefone ou @usuário faltando (a foto é opcional e não conta). */
export function perfilIncompleto(perfil: { telefone?: string | null; usuario?: string | null } | null): boolean {
  if (!perfil) return false;
  return !perfil.telefone?.trim() || !perfil.usuario?.trim();
}

function ehCelular(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(CONSULTA_CELULAR).matches;
}

function ItemMenu({ to, icone, children, onClick, extra }: { to: string; icone: ReactNode; children: string; onClick: () => void; extra?: ReactNode }) {
  return (
    <NavLink to={to} onClick={onClick} className="lateral-item" title={children}>
      {icone}
      <span className="lateral-texto">{children}</span>
      {extra && ' '}
      {extra}
    </NavLink>
  );
}

export default function Layout() {
  const { perfil, sair } = useAuth();
  const admin = ehAdmin(perfil);
  const pendentes = usePendentes(admin);
  const resumo = useResumoDoDia(perfil?.id);
  const contadorMelhorias = useContadorMelhorias(perfil?.id);
  const { pathname } = useLocation();
  const [gavetaAberta, setGavetaAberta] = useState(false);
  const [recolhida, setRecolhida] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(CHAVE_RECOLHIDA) === '1';
    } catch {
      return false;
    }
  });
  const botaoMenu = useRef<HTMLButtonElement>(null);

  const fecharGaveta = useCallback(() => setGavetaAberta(false), []);
  const [celular, setCelular] = useState(ehCelular);

  // Acompanha a troca entre layout de celular (gaveta) e desktop (barra recolhível).
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(CONSULTA_CELULAR);
    const aoMudar = () => {
      setCelular(mq.matches);
      if (!mq.matches) setGavetaAberta(false);
    };
    mq.addEventListener?.('change', aoMudar);
    return () => mq.removeEventListener?.('change', aoMudar);
  }, []);

  // Fecha a gaveta ao trocar de página (celular).
  useEffect(() => {
    setGavetaAberta(false);
  }, [pathname]);

  // Esc fecha a gaveta e devolve o foco ao botão ☰. Ao abrir, o foco vai para o 1º item
  // do menu (a gaveta vem antes do ☰ no DOM: sem isso o Tab seguia para o conteúdo atrás do véu).
  useEffect(() => {
    if (!gavetaAberta) return;
    document.querySelector<HTMLElement>('#menu-lateral .lateral-nav a')?.focus();
    const aoTeclar = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setGavetaAberta(false);
        botaoMenu.current?.focus();
      }
    };
    document.addEventListener('keydown', aoTeclar);
    return () => document.removeEventListener('keydown', aoTeclar);
  }, [gavetaAberta]);

  function alternarMenu() {
    if (celular) {
      setGavetaAberta((v) => !v);
      return;
    }
    setRecolhida((v) => {
      try {
        window.localStorage.setItem(CHAVE_RECOLHIDA, v ? '0' : '1');
      } catch {
        /* sem armazenamento */
      }
      return !v;
    });
  }

  const rotuloMenu = celular ? (gavetaAberta ? 'Fechar menu' : 'Abrir menu') : recolhida ? 'Expandir menu' : 'Recolher menu';
  const classes = ['app', recolhida ? 'lateral-recolhida' : '', gavetaAberta ? 'gaveta-aberta' : ''].filter(Boolean).join(' ');

  return (
    <ResumoHojeContext.Provider value={resumo}>
      <div className={classes}>
        <a href="#conteudo" className="pular-link" onClick={(e) => { e.preventDefault(); document.getElementById('conteudo')?.focus(); }}>
          Pular para o conteúdo
        </a>

        <aside id="menu-lateral" className="lateral" aria-label="Navegação">
          <div className="lateral-marca">
            <span className="marca-icone" aria-hidden="true">✓</span>
            <span className="lateral-texto lateral-titulo">
              CadÚnico <strong>Carnaubal</strong>
            </span>
            <button type="button" className="lateral-fechar botao-icone" aria-label="Fechar menu" onClick={() => { fecharGaveta(); botaoMenu.current?.focus(); }}>
              <IconeFechar />
            </button>
          </div>

          <nav className="lateral-nav" aria-label="Menu principal">
            <ItemMenu to="/novo" icone={<IconeMais />} onClick={fecharGaveta}>Novo atendimento</ItemMenu>
            <ItemMenu to="/meus" icone={<IconeLista />} onClick={fecharGaveta}>Meus atendimentos</ItemMenu>
            <ItemMenu to="/solicitacoes" icone={<IconeCaixa />} onClick={fecharGaveta}>Minhas solicitações</ItemMenu>
            {podeVerPainel(perfil) && <ItemMenu to="/painel" icone={<IconeGrafico />} onClick={fecharGaveta}>Painel</ItemMenu>}
            {podeVerPainel(perfil) && <ItemMenu to="/gestao" icone={<IconeAlvo />} onClick={fecharGaveta}>Gestão</ItemMenu>}
            {admin && (
              <ItemMenu
                to="/correcoes"
                icone={<IconeCorrecao />}
                onClick={fecharGaveta}
                extra={
                  pendentes > 0 ? (
                    <span className="contador">
                      {pendentes > 99 ? '99+' : pendentes}
                      <span className="sr-only"> {pendentes === 1 ? 'pendente' : 'pendentes'}</span>
                    </span>
                  ) : undefined
                }
              >
                Correções
              </ItemMenu>
            )}
            <ItemMenu
              to="/melhorias"
              icone={<IconeLampada />}
              onClick={fecharGaveta}
              extra={
                contadorMelhorias > 0 ? (
                  <span className="contador">
                    {contadorMelhorias > 99 ? '99+' : contadorMelhorias}
                    <span className="sr-only"> {contadorMelhorias === 1 ? 'novidade na sua lista' : 'novidades na sua lista'}</span>
                  </span>
                ) : undefined
              }
            >
              Melhorias
            </ItemMenu>
            <ItemMenu to="/novidades" icone={<IconeEstrela />} onClick={fecharGaveta}>Novidades</ItemMenu>
            {admin && <ItemMenu to="/admin" icone={<IconeEngrenagem />} onClick={fecharGaveta}>Administração</ItemMenu>}
          </nav>

          <div className="lateral-rodape">
            {perfil && (
              <NavLink to="/perfil" onClick={fecharGaveta} className="lateral-item lateral-perfil" title={`Meu perfil — ${perfil.nome}`}>
                <Avatar nome={perfil.nome} path={perfil.avatar_path} tamanho="p" decorativo />
                <span className="lateral-texto lateral-perfil-textos">
                  <span className="lateral-perfil-nome">{perfil.nome}</span>
                  <span className="lateral-perfil-sub">{perfil.usuario ? `@${perfil.usuario}` : 'Meu perfil'}</span>
                  <span className="sr-only"> — abrir meu perfil</span>
                </span>
              </NavLink>
            )}
            <ItemMenu to="/perfil" icone={<IconeUsuario />} onClick={fecharGaveta}>Meu perfil</ItemMenu>
            <ItemMenu to="/redefinir-senha" icone={<IconeChave />} onClick={fecharGaveta}>Alterar senha</ItemMenu>
            <BotaoTema className="lateral-item lateral-botao" comTexto />
            <button type="button" className="lateral-item lateral-botao" onClick={() => void sair()} title="Sair">
              <IconeSair />
              <span className="lateral-texto">Sair</span>
            </button>
            <p className="lateral-credito" title="Desenvolvido por Código Genial">
              <span className="credito-completo">
                Desenvolvido por <strong>Código Genial</strong>
              </span>
              <span className="credito-curto" aria-hidden="true">CG</span>
            </p>
          </div>
        </aside>

        <div className="fundo-gaveta" onClick={fecharGaveta} aria-hidden="true" />

        <div className="area-principal">
          <header className="barra-topo">
            <button
              ref={botaoMenu}
              type="button"
              className="botao-icone"
              aria-label={rotuloMenu}
              title={rotuloMenu}
              aria-controls="menu-lateral"
              aria-expanded={celular ? gavetaAberta : !recolhida}
              onClick={alternarMenu}
            >
              <IconeMenu />
            </button>
            <h1 className="barra-titulo">Registro de Atendimentos</h1>
          </header>

          <div className="area-conteudo">
            <main id="conteudo" className="conteudo" tabIndex={-1}>
              {pathname !== '/perfil' && perfilIncompleto(perfil) && (
                <div className="aviso-perfil">
                  <p>
                    <strong>Complete seu perfil:</strong> informe seu nome de usuário e telefone.
                  </p>
                  <Link to="/perfil" className="aviso-perfil-link">Ir para Meu perfil</Link>
                </div>
              )}
              <AvisoNovidades usuarioId={perfil?.id} />
              <Outlet />
            </main>
            <aside className="coluna-perfil" aria-label="Seu perfil e resumo do dia">
              <CartaoPerfil />
            </aside>
          </div>
          <footer className="rodape">CadÚnico · Carnaubal-CE</footer>
        </div>
      </div>
    </ResumoHojeContext.Provider>
  );
}
