import { useEffect, useState } from 'react';
import { EVENTO_AVATAR, invalidarAvatar, urlAvatar } from '../lib/avatar';
import { iniciais } from '../lib/saudacao';

interface Props {
  nome: string | null | undefined;
  /** perfis.avatar_path; sem foto mostra as iniciais. */
  path?: string | null;
  tamanho?: 'p' | 'm' | 'g';
  /** Ao lado do nome escrito: esconde dos leitores de tela (evita leitura repetida). */
  decorativo?: boolean;
  className?: string;
}

/** Foto do perfil (URL assinada do bucket privado "avatares") ou iniciais como alternativa. */
export default function Avatar({ nome, path, tamanho = 'm', decorativo = false, className = '' }: Props) {
  const [url, setUrl] = useState<string | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    if (!path) return;
    const aoMudar = (e: Event) => {
      if ((e as CustomEvent<string>).detail === path) setVersao((v) => v + 1);
    };
    window.addEventListener(EVENTO_AVATAR, aoMudar);
    return () => window.removeEventListener(EVENTO_AVATAR, aoMudar);
  }, [path]);

  useEffect(() => {
    let vivo = true;
    setUrl(null);
    setFalhou(false);
    if (!path) return;
    void urlAvatar(path).then((u) => {
      if (vivo) setUrl(u);
    });
    return () => {
      vivo = false;
    };
  }, [path, versao]);

  const classes = `avatar avatar-${tamanho}${className ? ` ${className}` : ''}`;
  const rotulo = nome?.trim() ? `Foto de ${nome.trim()}` : 'Foto do perfil';

  if (url && !falhou) {
    return (
      <img
        className={`${classes} avatar-foto`}
        src={url}
        alt={decorativo ? '' : rotulo}
        aria-hidden={decorativo ? true : undefined}
        width={256}
        height={256}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => {
          invalidarAvatar(path);
          setFalhou(true);
        }}
      />
    );
  }
  return decorativo ? (
    <span className={classes} aria-hidden="true">{iniciais(nome)}</span>
  ) : (
    <span className={classes} role="img" aria-label={nome?.trim() ? `Iniciais de ${nome.trim()}` : 'Sem foto'}>
      {iniciais(nome)}
    </span>
  );
}
