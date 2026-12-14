import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { PedidoEstruturadoSchema } from './interpreter.schema.js';
import { PROMPT_SISTEMA, montarMensagemUsuario } from './interpreter.prompt.js';

// Modelo pequeno para controlar custo na etapa de avaliação. Confira os modelos
// disponíveis na documentação da API antes de trocar.
export const MODELO_PADRAO = 'claude-haiku-5-5';

export function criarCliente() {
  // Lê a chave de ANTHROPIC_API_KEY (variável de ambiente).
  return new Anthropic();
}

export async function interpretarPedido(texto, { client, modelo, maxTokens = 2048 } = {}) {
  if (typeof texto !== 'string' || texto.trim() === '') {
    throw new Error('O pedido está vazio.');
  }

  const cliente = client ?? criarCliente();
  const modeloUsado = modelo ?? process.env.ANTHROPIC_MODEL ?? MODELO_PADRAO;

  const resposta = await cliente.messages.parse({
    model: modeloUsado,
    max_tokens: maxTokens,
    system: PROMPT_SISTEMA,
    messages: [{ role: 'user', content: montarMensagemUsuario(texto) }],
    output_config: { format: zodOutputFormat(PedidoEstruturadoSchema) }
  });

  if (resposta.stop_reason === 'refusal') {
    throw new Error('A IA recusou interpretar o pedido (refusal).');
  }
  if (resposta.stop_reason === 'max_tokens') {
    throw new Error('A resposta foi cortada por max_tokens; aumente o limite.');
  }
  if (!resposta.parsed_output) {
    throw new Error('A resposta não trouxe uma saída estruturada válida.');
  }

  return {
    pedido: resposta.parsed_output,
    modelo: modeloUsado,
    stopReason: resposta.stop_reason,
    uso: {
      entrada: resposta.usage?.input_tokens ?? 0,
      saida: resposta.usage?.output_tokens ?? 0
    }
  };
}
