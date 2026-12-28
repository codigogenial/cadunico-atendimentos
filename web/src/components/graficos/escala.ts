// Utilidades puras dos gráficos SVG (sem dependências).

/** Marcas "bonitas" do eixo de 0 até cobrir `maximo` (passos 1/2/2,5/5 × 10^n). */
export function marcasEixo(maximo: number, alvoMarcas = 4): number[] {
  if (!(maximo > 0)) return [0, 1];
  const bruto = maximo / alvoMarcas;
  const potencia = 10 ** Math.floor(Math.log10(bruto));
  const passo = [1, 2, 2.5, 5, 10].map((f) => f * potencia).find((p) => p >= bruto) ?? 10 * potencia;
  const marcas: number[] = [];
  for (let v = 0; v < maximo + passo * 0.999; v += passo) marcas.push(Math.round(v * 1000) / 1000);
  if (marcas.length < 2) marcas.push(passo);
  return marcas;
}

/** Número compacto para eixos: 1.234 → "1.234"; 12.500 → "12,5 mil". */
export function formatarEixo(v: number): string {
  if (Math.abs(v) >= 10000) return `${(v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil`;
  return v.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
}

/** Barra horizontal: canto de 4px arredondado só na ponta (direita), reta na base (esquerda). */
export function caminhoBarraH(x: number, y: number, largura: number, altura: number, raio = 4): string {
  if (largura <= 0) return '';
  const r = Math.min(raio, largura, altura / 2);
  const x1 = x + largura;
  return `M${x},${y}H${x1 - r}Q${x1},${y} ${x1},${y + r}V${y + altura - r}Q${x1},${y + altura} ${x1 - r},${y + altura}H${x}Z`;
}

/** Índices de rótulos do eixo X espaçados para caber (no máx. `quantos`), incluindo o primeiro e o último. */
export function indicesRotulos(total: number, quantos: number): number[] {
  if (total <= 0) return [];
  if (total <= quantos) return Array.from({ length: total }, (_, i) => i);
  const passo = Math.ceil((total - 1) / (quantos - 1));
  const saida: number[] = [];
  for (let i = 0; i < total; i += passo) saida.push(i);
  if (saida[saida.length - 1] !== total - 1) {
    if (total - 1 - saida[saida.length - 1] < passo / 2) saida.pop();
    saida.push(total - 1);
  }
  return saida;
}
