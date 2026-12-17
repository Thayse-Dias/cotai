// Adaptador: transforma linhas do banco no formato que o motor de comparação espera.

const ROTULOS_STATUS = {
  pendente: 'Pendente',
  em_verificacao: 'Em verificação',
  sem_resposta: 'Sem resposta',
  verificado: 'Verificado',
  inativo: 'Inativo'
};

const num = (v) => (v === null || v === undefined ? null : Number(v));

export function montarPedidoParaComparar(itens) {
  return {
    itens: itens.map((i) => ({
      chave: i.chave,
      descricao: i.descricao,
      quantidade: Number(i.quantidade),
      unidadeBase: i.unidade || 'un'
    }))
  };
}

// propostas: linhas já com itens (array) e ambiguidades pendentes (array de textos).
export function montarPropostasParaComparar(propostas, itensDoPedido) {
  const chavePorId = new Map(itensDoPedido.map((i) => [String(i.id), i.chave]));
  const unidadePorChave = new Map(itensDoPedido.map((i) => [i.chave, i.unidade || 'un']));
  return propostas.map((p) => ({
    id: String(p.id),
    fornecedor: p.fornecedor_nome,
    statusFornecedor: ROTULOS_STATUS[p.fornecedor_status] ?? p.fornecedor_status,
    validade: p.validade ?? null,
    prazoEntregaDias: num(p.prazo_entrega_dias),
    frete: num(p.frete),
    freteIncluso: p.frete_incluso === null || p.frete_incluso === undefined ? null : p.frete_incluso,
    freteGratisAcima: num(p.frete_gratis_acima),
    descontoAVistaPercentual: num(p.desconto_a_vista_percentual),
    precoAVistaTotal: num(p.preco_a_vista_total),
    alertas: (p.ambiguidades_pendentes ?? []).map((t) => `Ambiguidade pendente: ${t}`),
    itens: p.itens
      .filter((it) => it.pedido_item_id !== null && chavePorId.has(String(it.pedido_item_id)))
      .map((it) => {
        const chave = chavePorId.get(String(it.pedido_item_id));
        const fator = Number(it.fator_para_base);
        return {
          chave,
          precoUnitario: Number(it.preco_unitario),
          unidadeDoPreco: it.unidade_do_preco || unidadePorChave.get(chave),
          // Fator 1 é o valor padrão do banco: deixa o motor decidir pela unidade (milheiro, etc.).
          ...(fator !== 1 ? { fatorParaBase: fator } : {}),
          ...(it.quantidade !== null && it.quantidade !== undefined ? { quantidade: Number(it.quantidade) } : {}),
          ...(it.ambiguidade ? { ambiguidade: it.ambiguidade } : {})
        };
      })
  }));
}
