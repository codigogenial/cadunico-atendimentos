import { describe, expect, it } from 'vitest';
import { BOM, SEPARADOR_CSV, celulaCSV, gerarCSV } from '../src/lib/csv';

describe('celulaCSV', () => {
  it('texto simples sai sem aspas', () => {
    expect(celulaCSV('Maria da Silva')).toBe('Maria da Silva');
    expect(celulaCSV('INCLUSÃO - FAMÍLIA DE BAIXA RENDA')).toBe('INCLUSÃO - FAMÍLIA DE BAIXA RENDA');
  });

  it('null e undefined viram célula vazia', () => {
    expect(celulaCSV(null)).toBe('');
    expect(celulaCSV(undefined)).toBe('');
  });

  it('números e booleanos são convertidos sem prefixo anti-fórmula', () => {
    expect(celulaCSV(42)).toBe('42');
    expect(celulaCSV(0)).toBe('0');
    expect(celulaCSV(-5)).toBe('-5'); // número negativo legítimo (não é string)
    expect(celulaCSV(3.5)).toBe('3.5');
    expect(celulaCSV(true)).toBe('true');
  });

  it('datas viram ISO 8601', () => {
    expect(celulaCSV(new Date('2026-12-28T12:00:00Z'))).toBe('2026-12-28T12:00:00.000Z');
  });

  it('arrays são unidos por vírgula e objetos viram JSON entre aspas', () => {
    expect(celulaCSV(['A', 'B'])).toBe('A, B');
    expect(celulaCSV(['A', null])).toBe('"A, "'); // espaço final → aspas
    expect(celulaCSV({ a: 1 })).toBe('"{""a"":1}"');
  });

  it('aplica aspas quando há separador, aspas ou quebras de linha', () => {
    expect(celulaCSV('a;b')).toBe('"a;b"');
    expect(celulaCSV('diz "oi"')).toBe('"diz ""oi"""');
    expect(celulaCSV('linha1\nlinha2')).toBe('"linha1\nlinha2"');
    expect(celulaCSV('linha1\r\nlinha2')).toBe('"linha1\r\nlinha2"');
  });

  it('aplica aspas quando há espaço no início ou no fim (preserva o valor)', () => {
    expect(celulaCSV(' x')).toBe('" x"');
    expect(celulaCSV('x ')).toBe('"x "');
  });

  it.each(['=', '+', '-', '@'])('neutraliza injeção de fórmula iniciada por %s', (c) => {
    const saida = celulaCSV(`${c}HYPERLINK("http://mal.example")`);
    // prefixo ' e, por conter aspas, a célula inteira vai entre aspas
    expect(saida.startsWith(`"'${c}`)).toBe(true);
    expect(celulaCSV(`${c}1+1`)).toBe(`'${c}1+1`);
  });

  it('neutraliza fórmula iniciada por TAB e CR', () => {
    expect(celulaCSV('\t=1+1')).toBe("'\t=1+1");
    expect(celulaCSV('\r=1+1')).toBe('"\'\r=1+1"');
  });

  it('string numérica negativa também recebe prefixo (vem do usuário)', () => {
    expect(celulaCSV('-10')).toBe("'-10");
  });

  it('lista (ex.: marcadores) iniciada por = + - @ também é neutralizada (regressão v5)', () => {
    expect(celulaCSV(['=CMD()', 'BPC'])).toBe("'=CMD(), BPC");
    expect(celulaCSV(['@SUM(A1)'])).toBe("'@SUM(A1)");
    expect(celulaCSV([-5])).toBe("'-5"); // lista vira texto: prefixo por segurança
  });

  it('não altera texto que só contém = no meio', () => {
    expect(celulaCSV('a=b')).toBe('a=b');
  });
});

describe('gerarCSV', () => {
  const colunas = [
    { chave: 'nome', titulo: 'Nome RF' },
    { chave: 'nis', titulo: 'NIS' },
    { chave: 'obs', titulo: 'Observações; extras' },
  ];

  it('começa com BOM UTF-8, usa ; e termina cada linha com CRLF', () => {
    const csv = gerarCSV([{ nome: 'Ana', nis: '12345678900', obs: null }], colunas);
    expect(SEPARADOR_CSV).toBe(';');
    expect(csv.startsWith(BOM)).toBe(true);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toBe(`${BOM}Nome RF;NIS;"Observações; extras"\r\nAna;12345678900;\r\n`);
    expect(csv.endsWith('\r\n')).toBe(true);
  });

  it('sem linhas gera apenas o cabeçalho', () => {
    expect(gerarCSV([], colunas)).toBe(`${BOM}Nome RF;NIS;"Observações; extras"\r\n`);
  });

  it('chave ausente na linha vira célula vazia e a ordem segue as colunas', () => {
    const csv = gerarCSV([{ obs: 'x', nome: 'B' }], colunas);
    expect(csv.split('\r\n')[1]).toBe('B;;x');
  });

  it('quebras de linha dentro do valor ficam entre aspas e não quebram o registro', () => {
    const csv = gerarCSV([{ nome: 'C', nis: '', obs: 'l1\nl2' }], colunas);
    expect(csv).toBe(`${BOM}Nome RF;NIS;"Observações; extras"\r\nC;;"l1\nl2"\r\n`);
  });

  it('neutraliza fórmula em qualquer coluna, inclusive no cabeçalho', () => {
    const csv = gerarCSV([{ nome: '=cmd|"/C calc"!A0', nis: '+1', obs: '@SUM(A1)' }], [
      { chave: 'nome', titulo: '=Titulo' },
      { chave: 'nis', titulo: 'NIS' },
      { chave: 'obs', titulo: 'Obs' },
    ]);
    const [cab, linha] = csv.slice(1).split('\r\n');
    expect(cab).toBe("'=Titulo;NIS;Obs");
    expect(linha).toBe(`"'=cmd|""/C calc""!A0";'+1;'@SUM(A1)`);
  });
});
