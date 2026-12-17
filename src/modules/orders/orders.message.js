// Monta a mensagem que o comprador copia e envia ao fornecedor (nada é enviado automaticamente).

const TOPICOS_FORA_DA_MENSAGEM = new Set(['quantidade', 'entrega']);

const numero = (n) => String(n).replace('.', ',');

function especificacoes(item) {
  const texto = (item.especificacoes ?? []).filter((e) => e.origem === 'texto').map((e) => `${e.nome}: ${e.valor}`);
  return texto.length ? ` (${texto.join('; ')})` : '';
}

export function montarMensagem({ itens, perguntas = [], entregaLocal = '', prazo = '' }) {
  const linhas = ['Olá! Preciso de orçamento:'];
  for (const it of itens) {
    const qtd = it.quantidade === null || it.quantidade === undefined ? '' : `${numero(it.quantidade)}${it.unidade ? ` ${it.unidade}` : ''} de `;
    linhas.push(`• ${qtd}${it.descricao}${especificacoes(it)}`);
  }

  const relevantes = perguntas.filter((p) => !TOPICOS_FORA_DA_MENSAGEM.has(p.topico));
  for (const p of relevantes.filter((x) => x.resposta)) linhas.push(`Informação: ${p.texto} ${p.resposta}`);
  if (entregaLocal) linhas.push(`Entrega: ${entregaLocal}.`);
  if (prazo) linhas.push(`Prazo desejado: ${prazo}.`);
  linhas.push('Pode enviar o preço unitário, a validade da proposta, o frete e o prazo de entrega?');
  for (const p of relevantes.filter((x) => !x.resposta)) linhas.push(`Pergunta: ${p.texto}`);
  return linhas.join('\n');
}
