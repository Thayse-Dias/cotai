// Conversão de unidades de preço. Funções puras, sem IA.

const fmt = (n, min, max) => n.toLocaleString('pt-BR', { minimumFractionDigits: min, maximumFractionDigits: max });

export const FATORES_PADRAO = { un: 1, unidade: 1, dezena: 10, duzia: 12, cento: 100, milheiro: 1000 };

function norm(s) {
  return String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

// Converte o preço informado pelo fornecedor para o preço por unidade-base do pedido.
// item: { precoUnitario, unidadeDoPreco, unidadeBase, fatorParaBase? }
// fatorParaBase = quantas unidades-base cabem em uma unidade do preço (ex.: milheiro -> 1000 un).
export function converterPreco(item) {
  const preco = item.precoUnitario;
  if (typeof preco !== 'number' || !Number.isFinite(preco) || preco < 0) {
    return { ok: false, motivo: 'preço ausente ou inválido' };
  }
  const base = norm(item.unidadeBase);
  const doPreco = norm(item.unidadeDoPreco || item.unidadeBase);

  let fator;
  if (typeof item.fatorParaBase === 'number' && item.fatorParaBase > 0) {
    fator = item.fatorParaBase;
  } else if (doPreco === base) {
    fator = 1;
  } else if (base === 'un' && FATORES_PADRAO[doPreco] !== undefined) {
    fator = FATORES_PADRAO[doPreco];
  } else {
    return { ok: false, motivo: `não sei converter “${item.unidadeDoPreco}” para “${item.unidadeBase}”; informe o fator de conversão` };
  }

  const precoBase = Math.round((preco / fator) * 10000) / 10000;
  const convertido = fator !== 1;
  return {
    ok: true,
    precoBase,
    fator,
    convertido,
    descricaoConversao: convertido ? `preço de ${fmt(preco, 2, 2)} por ${item.unidadeDoPreco} convertido para ${fmt(precoBase, 0, 4)} por ${item.unidadeBase}` : ''
  };
}
