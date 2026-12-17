import { z } from 'zod';
import { PedidoEstruturadoSchema } from '../interpreter/interpreter.schema.js';

const ator = z.string().trim().min(1, 'Informe quem está fazendo esta ação.').max(100);
const canal = z.enum(['whatsapp', 'email', 'telefone', 'portal', 'visita', 'outro']);
const dinheiro = z.number().nonnegative().max(9_999_999_999);

export const criarPedidoSchema = z.strictObject({
  texto: z.string().trim().min(1, 'Informe o texto do pedido.').max(4000),
  interpretacao: PedidoEstruturadoSchema.optional(),
  criadoPor: ator.optional()
});

export const atualizarPedidoSchema = z
  .strictObject({ entregaLocal: z.string().trim().max(200).optional(), prazo: z.string().trim().max(100).optional() })
  .refine((d) => d.entregaLocal !== undefined || d.prazo !== undefined, { message: 'Informe entregaLocal e/ou prazo.' });

export const atualizarItemSchema = z.strictObject({
  quantidade: z.number().positive('A quantidade deve ser maior que zero.').max(1_000_000_000),
  unidade: z.string().trim().max(30).optional()
});

export const responderPerguntaSchema = z.strictObject({ resposta: z.string().trim().min(1, 'Informe a resposta.').max(500) });

export const aprovarPedidoSchema = z.strictObject({ aprovadoPor: ator });

export const criarEnviosSchema = z.strictObject({
  fornecedores: z
    .array(z.string().regex(/^F[0-9]{2,}$/, 'Código no formato F01, F02…'))
    .min(1, 'Informe pelo menos um fornecedor.')
    .max(20)
    .refine((l) => new Set(l).size === l.length, { message: 'Há fornecedores repetidos.' }),
  canal: canal.optional(),
  responsavel: ator.optional()
});

export const atualizarEnvioSchema = z.strictObject({
  status: z.enum(['enviado', 'sem_resposta']),
  canal: canal.optional(),
  responsavel: ator
});

const itemProposta = z.strictObject({
  posicaoItem: z.number().int().positive().optional(),
  descricaoOriginal: z.string().trim().min(1).max(300),
  quantidade: z.number().positive().max(1_000_000_000).optional(),
  unidadeEscrita: z.string().trim().max(40).optional(),
  unidadeInferida: z.string().trim().max(40).optional(),
  origemUnidade: z.enum(['tabela', 'descricao', 'observacao', 'inferido']).optional(),
  unidadeDoPreco: z.string().trim().max(40).default(''),
  precoUnitario: dinheiro,
  fatorParaBase: z.number().positive().max(1_000_000).optional(),
  totalEscrito: dinheiro.optional(),
  trechoDocumento: z.string().max(500).optional(),
  ambiguidade: z.string().trim().min(1).max(500).optional()
});

export const registrarPropostaSchema = z
  .strictObject({
    formato: z.enum(['pdf_sistema', 'foto', 'whatsapp_texto', 'whatsapp_audio', 'email', 'planilha', 'portal', 'outro']),
    numeroDocumento: z.string().trim().max(60).optional(),
    emissao: z.iso.date().optional(),
    validade: z.iso.date().optional(),
    totalAPrazo: dinheiro.optional(),
    precoAVistaTotal: dinheiro.optional(),
    descontoAVistaPercentual: z.number().min(0).max(100).optional(),
    frete: dinheiro.optional(),
    freteIncluso: z.boolean().optional(),
    freteGratisAcima: dinheiro.optional(),
    prazoEntregaDias: z.number().int().min(0).max(3650).optional(),
    condicaoPagamento: z.string().trim().max(300).optional(),
    observacoesOriginais: z.string().max(2000).optional(),
    documentoRef: z.string().trim().max(300).optional(),
    registradaPor: ator.optional(),
    itens: z.array(itemProposta).min(1, 'Informe pelo menos um item.').max(100),
    ambiguidades: z.array(z.string().trim().min(1).max(500)).max(50).default([])
  })
  .refine((d) => !d.emissao || !d.validade || d.validade >= d.emissao, {
    message: 'A validade não pode ser anterior à emissão.',
    path: ['validade']
  });

export const resolverAmbiguidadeSchema = z.strictObject({
  resolucao: z.string().trim().min(1, 'Explique como foi resolvida.').max(500),
  resolvidaPor: ator
});

export const aprovarCompraSchema = z.strictObject({
  propostaId: z.number().int().positive(),
  aprovadoPor: ator,
  observacao: z.string().trim().max(500).optional()
});

export const filtroPedidosSchema = z.strictObject({
  status: z.enum(['interpretado', 'aprovado', 'enviado', 'comparado', 'encerrado', 'cancelado']).optional(),
  limite: z.coerce.number().int().min(1).max(100).default(50)
});

export const criterioSchema = z.strictObject({ criterio: z.enum(['total', 'avista']).default('total') });
