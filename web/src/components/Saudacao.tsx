import { Link } from 'react-router-dom';
import type { ReactNode } from 'react';
import { podeVerPainel, useAuth } from '../lib/auth';
import { useResumoHoje } from '../lib/resumoHoje';
import { formatarData, hojeISO } from '../lib/datas';
import { primeiroNome, saudacao } from '../lib/saudacao';
import { IconeAlvo, IconeCaixa, IconeGrafico, IconeLista, IconeMais } from './Icones';
import { useMinhaMeta } from '../hooks/useMinhaMeta';
import MinhaMeta from './gestao/MinhaMeta';
import { formatarDecimal } from '../lib/gestao';

/** Referência visual do anel quando não há meta (o anel enche até esta quantidade; não é meta oficial). */
export const REFERENCIA_ANEL = 10;

/** Referência do anel: a meta diária de atendimentos (v4), se existir; senão REFERENCIA_ANEL. */
export function referenciaAnel(metaDiaria: number | null | undefined): number {
  return metaDiaria && metaDiaria > 0 ? metaDiaria : REFERENCIA_ANEL;
}

function Anel({ valor, metaDiaria }: { valor: number; metaDiaria: number | null }) {
  const r = 34;
  const c = 2 * Math.PI * r;
  const fracao = Math.min(1, valor / referenciaAnel(metaDiaria));
  const rotulo = metaDiaria
    ? `${valor} atendimento(s) registrado(s) hoje de uma meta diária de ${formatarDecimal(metaDiaria)}`
    : `${valor} atendimento(s) registrado(s) hoje`;
  return (
    <div className="anel" role="img" aria-label={rotulo} title={metaDiaria ? `Meta diária: ${formatarDecimal(metaDiaria)}` : undefined}>
      <svg viewBox="0 0 80 80" width="88" height="88" aria-hidden="true" focusable="false">
        <circle cx="40" cy="40" r={r} className="anel-trilha" />
        <circle
          cx="40"
          cy="40"
          r={r}
          className="anel-progresso"
          strokeDasharray={`${c * fracao} ${c}`}
          transform="rotate(-90 40 40)"
        />
      </svg>
      <span className="anel-numero" aria-hidden="true">
        {valor}
        <small>{metaDiaria ? `de ${formatarDecimal(metaDiaria, 0)}` : 'hoje'}</small>
      </span>
    </div>
  );
}

function Atalho({ to, icone, titulo, descricao }: { to: string; icone: ReactNode; titulo: string; descricao: string }) {
  return (
    <Link to={to} className="atalho">
      <span className="atalho-icone">{icone}</span>
      <span className="atalho-textos">
        <span className="atalho-titulo">{titulo}</span>{' '}
        <span className="atalho-descricao">{descricao}</span>
      </span>
    </Link>
  );
}

/** Banner de saudação + atalhos (página inicial / Novo atendimento). */
export default function Saudacao() {
  const { perfil, crasNome } = useAuth();
  const resumo = useResumoHoje();
  const nome = primeiroNome(perfil?.nome);
  const minhaMeta = useMinhaMeta(perfil?.id);
  return (
    <>
      <section className="banner" aria-label="Boas-vindas">
        <div className="banner-textos">
          <p className="banner-titulo">
            Olá{nome ? `, ${nome}` : ''}! {saudacao()}
          </p>
          <p className="banner-sub">
            {crasNome ? `${crasNome} · ` : ''}Hoje é {formatarData(hojeISO())}
          </p>
        </div>
        <Anel valor={resumo.quantidade} metaDiaria={minhaMeta.diariaAtendimentos} />
      </section>
      <MinhaMeta estado={minhaMeta} />
      <nav className="atalhos" aria-label="Atalhos">
        <Atalho to="/novo" icone={<IconeMais tamanho={22} />} titulo="Novo atendimento" descricao="Registrar com cronômetro" />
        <Atalho to="/meus" icone={<IconeLista tamanho={22} />} titulo="Meus atendimentos" descricao="Lista do dia e correções" />
        <Atalho to="/solicitacoes" icone={<IconeCaixa tamanho={22} />} titulo="Minhas solicitações" descricao="Acompanhar pedidos" />
        {podeVerPainel(perfil) && (
          <Atalho to="/painel" icone={<IconeGrafico tamanho={22} />} titulo="Painel" descricao="Totais, tempo e CSV" />
        )}
        {podeVerPainel(perfil) && (
          <Atalho to="/gestao" icone={<IconeAlvo tamanho={22} />} titulo="Gestão" descricao="Metas, gráficos e relatórios" />
        )}
      </nav>
    </>
  );
}
