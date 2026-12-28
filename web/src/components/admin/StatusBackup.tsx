import { useEffect, useState } from 'react';
import { formatarDataHora } from '../../lib/datas';
import { formatarDecimal } from '../../lib/gestao';
import { supabase } from '../../lib/supabase';
import type { RegistroOperacao } from '../../lib/types';

export const LIMITE_DIAS_BACKUP = 8;
export const LIMITE_BANCO_MB = 400;
export const COTA_BANCO_MB = 500;

export interface SituacaoBackup {
  ultimoOk: RegistroOperacao | null;
  ultimo: RegistroOperacao | null;
  /** Tamanho do banco no registro mais recente que trouxe o dado (MB). */
  bancoMB: number | null;
  /** Último backup ok há mais de 8 dias (ou nenhum). */
  atrasado: boolean;
  bancoGrande: boolean;
  ultimoFalhou: boolean;
}

/** Avalia os registros (mais recentes primeiro) — 11.7: aviso se o último ok tiver > 8 dias ou o banco > 400 MB. */
export function avaliarBackup(registros: RegistroOperacao[], agora: Date = new Date()): SituacaoBackup {
  const ordenados = [...registros].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const ultimo = ordenados[0] ?? null;
  const ultimoOk = ordenados.find((r) => r.status === 'ok') ?? null;
  const comTamanho = ordenados.find((r) => r.detalhes && Number(r.detalhes.banco_bytes) > 0);
  const bancoMB = comTamanho ? Number(comTamanho.detalhes!.banco_bytes) / (1024 * 1024) : null;
  const atrasado = !ultimoOk || agora.getTime() - new Date(ultimoOk.created_at).getTime() > LIMITE_DIAS_BACKUP * 86400000;
  return {
    ultimoOk,
    ultimo,
    bancoMB,
    atrasado,
    bancoGrande: bancoMB !== null && bancoMB > LIMITE_BANCO_MB,
    ultimoFalhou: ultimo?.status === 'falha',
  };
}

/** Administração: "Último backup" + avisos de backup atrasado e banco perto da cota (lê registros_operacao; só admin pela RLS). */
export default function StatusBackup() {
  const [registros, setRegistros] = useState<RegistroOperacao[] | null>(null);
  const [indisponivel, setIndisponivel] = useState(false);

  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const { data, error } = await supabase
          .from('registros_operacao')
          .select('id, tipo, status, detalhes, created_at')
          .eq('tipo', 'backup')
          .order('created_at', { ascending: false })
          .limit(20);
        if (error) throw error;
        if (vivo) setRegistros((data ?? []) as RegistroOperacao[]);
      } catch {
        if (vivo) setIndisponivel(true);
      }
    })();
    return () => {
      vivo = false;
    };
  }, []);

  if (indisponivel) {
    return <p className="status-backup texto-pequeno texto-suave">Situação do backup indisponível (banco ainda sem a versão 5?).</p>;
  }
  if (!registros) return null;
  const s = avaliarBackup(registros);
  const tamanho = s.bancoMB === null ? null : `tamanho do banco ${formatarDecimal(s.bancoMB)} MB de ${COTA_BANCO_MB} MB`;

  return (
    <div className="status-backup" aria-labelledby="t-backup">
      <h3 id="t-backup" className="sr-only">Situação do backup</h3>
      <p className="texto-pequeno">
        {s.ultimoOk ? (
          <>
            <strong>Último backup:</strong> {formatarDataHora(s.ultimoOk.created_at)}
            {tamanho ? ` (${tamanho})` : ''}
          </>
        ) : (
          <>
            <strong>Último backup:</strong> nenhum backup concluído registrado{tamanho ? ` (${tamanho})` : ''}
          </>
        )}
      </p>
      {s.atrasado && (
        <p className="aviso-alerta" role="alert">
          <strong>Backup atrasado:</strong>{' '}
          {s.ultimoOk ? `o último backup concluído tem mais de ${LIMITE_DIAS_BACKUP} dias.` : 'ainda não há backup concluído.'} Verifique o workflow
          "Backup semanal" no GitHub Actions (pode ter sido desativado) e rode-o manualmente.
        </p>
      )}
      {s.ultimoFalhou && !s.atrasado && (
        <p className="aviso-alerta" role="alert">
          <strong>A última tentativa de backup falhou</strong> em {formatarDataHora(s.ultimo!.created_at)}. Confira o histórico do GitHub Actions.
        </p>
      )}
      {s.bancoGrande && (
        <p className="aviso-alerta" role="alert">
          <strong>Banco perto do limite:</strong> {formatarDecimal(s.bancoMB)} MB de {COTA_BANCO_MB} MB do plano gratuito. Planeje limpeza ou mudança
          de plano antes de chegar ao limite.
        </p>
      )}
    </div>
  );
}
