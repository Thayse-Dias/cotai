import { z } from 'zod';

// Observação: a saída estruturada da API não aceita certas restrições (mínimo, máximo)
// e limita campos opcionais e tipos "ou nulo". Por isso este schema não tem campos
// opcionais nem nulos: o que não existe vira string vazia, lista vazia ou booleano.

export const ORIGENS = ['texto', 'inferido'];
export const TOPICOS = ['quantidade', 'entrega', 'especificacao', 'medida', 'compatibilidade', 'marca', 'outro'];

export const EspecificacaoSchema = z.object({
  nome: z.string().describe('Nome da característica, por exemplo diâmetro, cor, marca, material.'),
  valor: z.string().describe('Valor da característica.'),
  origem: z
    .enum(ORIGENS)
    .describe('"texto" se o valor aparece no pedido; "inferido" se foi deduzido por conhecimento do assunto.'),
  trecho: z
    .string()
    .describe('Trecho copiado literalmente do pedido que sustenta o valor. Vazio se a origem for "inferido".')
});

export const ItemPedidoSchema = z.object({
  descricao: z.string().describe('Nome do item, sem inventar características que não estão no pedido.'),
  quantidadeInformada: z.boolean().describe('true somente se o pedido traz a quantidade deste item.'),
  quantidade: z.number().describe('Quantidade pedida; 0 quando não informada.'),
  unidade: z.string().describe('Unidade escrita no pedido (saco, barra, m, lata); vazio se não informada.'),
  especificacoes: z.array(EspecificacaoSchema),
  faltando: z.array(z.string()).describe('Características relevantes que o pedido não informa.')
});

export const PerguntaSchema = z.object({
  topico: z.enum(TOPICOS),
  item: z.string().describe('Descrição curta do item a que a pergunta se refere; vazio se for geral.'),
  texto: z.string().describe('Pergunta curta e objetiva ao comprador, em português.')
});

export const PedidoEstruturadoSchema = z.object({
  itens: z.array(ItemPedidoSchema),
  entregaLocal: z.string().describe('Local de entrega citado no pedido; vazio se não citado.'),
  prazo: z.string().describe('Prazo citado no pedido; vazio se não citado.'),
  perguntas: z.array(PerguntaSchema),
  avisos: z.array(z.string()).describe('Suposições, ambiguidades e correções de digitação percebidas.')
});
