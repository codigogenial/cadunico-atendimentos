import { useEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import { brParaISO, hojeISO, isoParaBR, isoValida, mascararDataBR } from '../lib/datas';

interface Props {
  id: string;
  rotulo: ReactNode;
  /** Valor ISO AAAA-MM-DD (ou '' quando vazio/incompleto). */
  valor: string;
  /** Recebe o ISO quando a data digitada é real; '' enquanto vazia/incompleta/inválida. */
  onChange: (iso: string) => void;
  /** Data máxima ISO (ex.: hoje): datas posteriores mostram erro. */
  max?: string;
  min?: string;
  obrigatorio?: boolean;
  /** Erro externo (ex.: validação do formulário); tem prioridade sobre o erro local. */
  erro?: string | null;
  inputRef?: Ref<HTMLInputElement>;
  className?: string;
}

/** Erro de uma data digitada em dd/mm/aaaa (exportado para testes). */
export function erroDataBR(texto: string, max?: string, min?: string): string | null {
  if (!texto) return null;
  const iso = brParaISO(texto);
  if (!iso) return texto.length < 10 ? 'Data incompleta. Use o formato dd/mm/aaaa.' : 'Data inválida. Verifique dia, mês e ano.';
  if (max && iso > max) return max === hojeISO() ? 'A data não pode ser futura.' : `A data deve ser até ${isoParaBR(max)}.`;
  if (min && iso < min) return `A data deve ser a partir de ${isoParaBR(min)}.`;
  return null;
}

/**
 * Campo de data SEMPRE em dd/mm/aaaa (independe do idioma do navegador), com máscara ao digitar.
 * Internamente o app trabalha com ISO AAAA-MM-DD.
 */
export default function CampoData({ id, rotulo, valor, onChange, max, min, obrigatorio, erro, inputRef, className = 'campo' }: Props) {
  const [texto, setTexto] = useState(() => isoParaBR(valor));
  const [tocado, setTocado] = useState(false);
  const ultimoEmitido = useRef(valor);

  // Valor alterado de fora (ex.: botão "Hoje", limpar formulário): sincroniza o texto.
  useEffect(() => {
    if (valor !== ultimoEmitido.current) {
      ultimoEmitido.current = valor;
      setTexto(isoValida(valor) ? isoParaBR(valor) : '');
      setTocado(false);
    }
  }, [valor]);

  function mudar(bruto: string) {
    const mascarado = mascararDataBR(bruto);
    setTexto(mascarado);
    const iso = brParaISO(mascarado) ?? '';
    if (iso !== ultimoEmitido.current) {
      ultimoEmitido.current = iso;
      onChange(iso);
    }
  }

  const erroLocal = tocado || texto.length === 10 ? erroDataBR(texto, max, min) : null;
  const mensagem = erro || erroLocal;
  const idDica = `dica-${id}`;
  const idErro = `erro-${id}`;

  return (
    <div className={className}>
      <label htmlFor={id}>{rotulo}</label>
      <input
        id={id}
        ref={inputRef}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder="dd/mm/aaaa"
        maxLength={10}
        pattern="\d{2}/\d{2}/\d{4}"
        required={obrigatorio}
        value={texto}
        aria-invalid={mensagem ? true : undefined}
        aria-describedby={mensagem ? `${idErro} ${idDica}` : idDica}
        onChange={(e) => mudar(e.target.value)}
        onBlur={() => {
          // "5/3/2026" (dia/mês com 1 dígito, digitados com barra) vira "05/03/2026".
          const curto = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(texto);
          if (curto && texto.length < 10) mudar(`${curto[1].padStart(2, '0')}/${curto[2].padStart(2, '0')}/${curto[3]}`);
          setTocado(true);
        }}
      />
      <span id={idDica} className="sr-only">Formato dia/mês/ano, por exemplo 28/12/2026.</span>
      {mensagem && <p id={idErro} className="erro-campo">{mensagem}</p>}
    </div>
  );
}
