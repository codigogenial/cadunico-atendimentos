import { useEffect, useId, useRef, useState } from 'react';
import Avatar from './Avatar';
import { enviarAvatar, prepararAvatar, removerAvatar, TIPOS_IMAGEM_ACEITOS } from '../lib/avatar';
import { mensagemErro } from '../lib/supabase';
import type { MensagemEstado } from './Mensagem';

interface Props {
  uid: string;
  nome: string;
  avatarPath: string | null | undefined;
  /** Chamado após enviar ou remover (para recarregar o perfil/lista). */
  onAlterado: () => void;
  notificar: (m: MensagemEstado) => void;
  tamanho?: 'm' | 'g';
}

/**
 * Escolher / trocar / remover a foto. A imagem é recortada quadrada e reduzida para 256×256 JPEG
 * no navegador; a prévia aparece antes de confirmar o envio.
 */
export default function EditorFoto({ uid, nome, avatarPath, onAlterado, notificar, tamanho = 'g' }: Props) {
  const idInput = useId();
  const input = useRef<HTMLInputElement>(null);
  const [previa, setPrevia] = useState<{ blob: Blob; url: string } | null>(null);
  const [ocupado, setOcupado] = useState<'preparando' | 'enviando' | 'removendo' | null>(null);

  // Libera a URL blob: da prévia ao trocar/desmontar.
  useEffect(() => () => {
    if (previa) URL.revokeObjectURL(previa.url);
  }, [previa]);

  async function escolher(arquivo: File | undefined) {
    if (!arquivo) return;
    setOcupado('preparando');
    try {
      const blob = await prepararAvatar(arquivo);
      setPrevia({ blob, url: URL.createObjectURL(blob) });
    } catch (e) {
      notificar({ tipo: 'erro', texto: e instanceof Error ? e.message : 'Não foi possível ler a imagem.' });
    } finally {
      setOcupado(null);
      if (input.current) input.current.value = '';
    }
  }

  async function enviar() {
    if (!previa) return;
    setOcupado('enviando');
    try {
      await enviarAvatar(uid, previa.blob);
      setPrevia(null);
      notificar({ tipo: 'sucesso', texto: 'Foto atualizada.' });
      onAlterado();
    } catch (e) {
      notificar({ tipo: 'erro', texto: `Não foi possível enviar a foto. ${mensagemErro(e)}` });
    } finally {
      setOcupado(null);
    }
  }

  async function remover() {
    if (!window.confirm('Remover a foto do perfil?')) return;
    setOcupado('removendo');
    try {
      await removerAvatar(uid, avatarPath);
      notificar({ tipo: 'sucesso', texto: 'Foto removida.' });
      onAlterado();
    } catch (e) {
      notificar({ tipo: 'erro', texto: `Não foi possível remover a foto. ${mensagemErro(e)}` });
    } finally {
      setOcupado(null);
    }
  }

  return (
    <div className="editor-foto">
      {previa ? (
        <img className={`avatar avatar-${tamanho} avatar-foto`} src={previa.url} alt="Prévia da nova foto" width={256} height={256} />
      ) : (
        <Avatar nome={nome} path={avatarPath} tamanho={tamanho} />
      )}
      <div className="editor-foto-acoes">
        {previa ? (
          <>
            <button type="button" className="botao botao-primario botao-pequeno" disabled={ocupado !== null} onClick={() => void enviar()}>
              {ocupado === 'enviando' ? 'Enviando…' : 'Usar esta foto'}
            </button>
            <button type="button" className="botao botao-pequeno" disabled={ocupado !== null} onClick={() => setPrevia(null)}>
              Cancelar
            </button>
          </>
        ) : (
          <>
            <input
              ref={input}
              id={idInput}
              className="sr-only entrada-arquivo"
              type="file"
              accept={TIPOS_IMAGEM_ACEITOS.join(',')}
              disabled={ocupado !== null}
              onChange={(e) => void escolher(e.target.files?.[0])}
            />
            <label htmlFor={idInput} className={`botao botao-secundario botao-pequeno${ocupado ? ' desabilitado' : ''}`}>
              {ocupado === 'preparando' ? 'Preparando…' : avatarPath ? 'Trocar foto' : 'Escolher foto'}
              {/* Na Administração há um botão por usuário: o leitor de tela diz de quem é a foto. */}
              {nome && ocupado !== 'preparando' && <span className="sr-only"> de {nome}</span>}
            </label>
            {avatarPath && (
              <button type="button" className="botao botao-pequeno" disabled={ocupado !== null} onClick={() => void remover()}>
                {ocupado === 'removendo' ? 'Removendo…' : 'Remover foto'}
                {nome && ocupado !== 'removendo' && <span className="sr-only"> de {nome}</span>}
              </button>
            )}
          </>
        )}
      </div>
      <p className="texto-suave texto-pequeno editor-foto-dica">JPG, PNG ou WEBP até 5 MB. A foto é recortada em quadrado.</p>
    </div>
  );
}
