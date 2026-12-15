import { converterPreco } from './units.js';

// Motor de comparação de propostas. Funções puras: a mesma entrada dá sempre a mesma saída.
// Nada aqui chama IA: a IA só extrai os dados da proposta; as contas são feitas pelo código.

const arred2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const brl = (n) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

function paraUTC(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso ?? ''));
  if (!m) throw new Error(`Data inválida (use AAAA-MM-DD): ${iso}`);
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

export function diasEntre(deISO, paraISO) {
  return Math.round((paraUTC(paraISO) - paraUTC(deISO)) / 86400000);
}

function analisarProposta(pedido, proposta, hoje) {
  const alertas = [...(proposta.alertas ?? [])];
  const linhas = [];
  const faltando = [];

  for (const pi of pedido.itens) {
    const it = (proposta.itens ?? []).find((i) => i.chave === pi.chave);
    if (!it) {
      faltando.push(pi.chave);
      continue;
    }
    const conv = converterPreco({ ...it, unidadeBase: it.unidadeBase ?? pi.unidadeBase });
    if (!conv.ok) {
      alertas.push(`${pi.descricao}: ${conv.motivo}`);
      faltando.push(pi.chave);
      continue;
    }
    if (conv.convertido) alertas.push(`${pi.descricao}: ${conv.descricaoConversao}`);
    if (typeof it.quantidade === 'number' && it.quantidade !== pi.quantidade) {
      alertas.push(`${pi.descricao}: a proposta cotou ${it.quantidade}, o pedido tem ${pi.quantidade}`);
    }
    if (it.ambiguidade) alertas.push(`${pi.descricao}: ${it.ambiguidade}`);
    linhas.push({
      chave: pi.chave,
      descricao: pi.descricao,
      quantidade: pi.quantidade,
      unidadeBase: it.unidadeBase ?? pi.unidadeBase,
      precoUnitarioBase: conv.precoBase,
      total: arred2(conv.precoBase * pi.quantidade),
      convertido: conv.convertido
    });
  }

  const subtotal = arred2(linhas.reduce((a, l) => a + l.total, 0));

  // Frete
  const freteGratis = typeof proposta.freteGratisAcima === 'number' && subtotal >= proposta.freteGratisAcima;
  const freteInformado = freteGratis || typeof proposta.frete === 'number';
  const frete = freteGratis ? 0 : proposta.frete ?? 0;
  if (!freteInformado) {
    alertas.push('Frete não informado: o total pode estar incompleto.');
  } else if (frete === 0 && !freteGratis && (proposta.freteIncluso === null || proposta.freteIncluso === undefined)) {
    alertas.push('Frete 0,00 sem dizer se a entrega está incluída.');
  }

  const total = arred2(subtotal + frete);

  // Preço à vista
  let totalAVista = null;
  if (typeof proposta.precoAVistaTotal === 'number') totalAVista = arred2(proposta.precoAVistaTotal);
  else if (typeof proposta.descontoAVistaPercentual === 'number') {
    totalAVista = arred2(subtotal * (1 - proposta.descontoAVistaPercentual / 100) + frete);
  }
  const descontoAVistaPct = totalAVista !== null && total > 0 ? Math.round(((total - totalAVista) / total) * 10000) / 100 : null;

  // Validade
  let validade = { data: proposta.validade ?? null, dias: null, vencida: false };
  if (proposta.validade) {
    const dias = diasEntre(hoje, proposta.validade);
    validade = { data: proposta.validade, dias, vencida: dias < 0 };
    if (dias < 0) alertas.push(`Proposta vencida em ${proposta.validade}: os preços podem ter mudado.`);
    else if (dias <= 2) alertas.push(`A proposta vence em ${dias} dia(s).`);
  } else {
    alertas.push('Validade da proposta não informada.');
  }

  if (proposta.prazoEntregaDias === null || proposta.prazoEntregaDias === undefined) {
    alertas.push('Prazo de entrega não informado.');
  }

  return {
    id: proposta.id,
    fornecedor: proposta.fornecedor,
    statusFornecedor: proposta.statusFornecedor ?? 'Pendente',
    cobertura: { cotados: linhas.length, total: pedido.itens.length, completa: faltando.length === 0 },
    // Uma proposta que não cotou tudo não pode ser comparada pelo total.
    comparavel: faltando.length === 0,
    faltando,
    linhas,
    subtotal,
    frete,
    freteInformado,
    total,
    totalCompleto: freteInformado,
    totalAVista,
    descontoAVistaPct,
    validade,
    prazoEntregaDias: proposta.prazoEntregaDias ?? null,
    alertas
  };
}

export function compararPropostas(pedido, propostas, { hoje, criterio = 'total' } = {}) {
  if (!hoje) throw new Error('Informe "hoje" no formato AAAA-MM-DD.');
  if (!pedido?.itens?.length) throw new Error('O pedido não tem itens.');
  if (!['total', 'avista'].includes(criterio)) throw new Error('Critério deve ser "total" ou "avista".');

  const analisadas = propostas.map((p) => analisarProposta(pedido, p, hoje));
  const valorDe = (a) => (criterio === 'avista' ? a.totalAVista ?? a.total : a.total);

  const elegiveis = analisadas
    .filter((a) => a.cobertura.completa && !a.validade.vencida)
    .sort((a, b) => valorDe(a) - valorDe(b) || (a.prazoEntregaDias ?? 1e9) - (b.prazoEntregaDias ?? 1e9) || a.id.localeCompare(b.id));

  const matrizPrecos = {};
  const menorPrecoPorItem = {};
  for (const pi of pedido.itens) {
    matrizPrecos[pi.chave] = {};
    for (const a of analisadas) {
      const l = a.linhas.find((x) => x.chave === pi.chave);
      if (l) {
        matrizPrecos[pi.chave][a.id] = l.precoUnitarioBase;
        const atual = menorPrecoPorItem[pi.chave];
        if (!atual || l.precoUnitarioBase < atual.preco) menorPrecoPorItem[pi.chave] = { id: a.id, preco: l.precoUnitarioBase };
      }
    }
  }

  let recomendacao = null;
  if (elegiveis.length > 0) {
    const melhor = elegiveis[0];
    const segunda = elegiveis[1] ?? null;
    const ressalvas = [...melhor.alertas];
    if (melhor.statusFornecedor !== 'Verificado') ressalvas.push(`Fornecedor ainda não verificado (status: ${melhor.statusFornecedor}).`);
    recomendacao = {
      id: melhor.id,
      fornecedor: melhor.fornecedor,
      criterio,
      valor: valorDe(melhor),
      economiaSobreSegunda: segunda ? arred2(valorDe(segunda) - valorDe(melhor)) : null,
      economiaPercentual: segunda ? Math.round(((valorDe(segunda) - valorDe(melhor)) / valorDe(segunda)) * 10000) / 100 : null,
      ressalvas,
      observacao: 'Sugestão para apoiar a decisão. A aprovação é humana.'
    };
  }

  return {
    hoje,
    criterio,
    propostas: analisadas,
    ranking: elegiveis.map((a) => a.id),
    parciais: analisadas.filter((a) => !a.cobertura.completa).map((a) => ({ id: a.id, faltando: a.faltando })),
    vencidas: analisadas.filter((a) => a.validade.vencida).map((a) => a.id),
    matrizPrecos,
    menorPrecoPorItem,
    recomendacao,
    motivoSemRecomendacao: recomendacao ? null : 'Nenhuma proposta completa e vigente.'
  };
}

export { brl };
