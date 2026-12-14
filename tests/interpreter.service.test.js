import { describe, it, expect, vi } from 'vitest';
import { interpretarPedido } from '../src/modules/interpreter/interpreter.service.js';
import { PedidoEstruturadoSchema } from '../src/modules/interpreter/interpreter.schema.js';

const pedidoValido = {
  itens: [{ descricao: 'Cimento', quantidadeInformada: true, quantidade: 5, unidade: 'saco', especificacoes: [], faltando: [] }],
  entregaLocal: '',
  prazo: '',
  perguntas: [],
  avisos: []
};

const clienteFalso = (resposta) => ({ messages: { parse: vi.fn().mockResolvedValue(resposta) } });

describe('schema do pedido estruturado', () => {
  it('aceita um pedido válido', () => {
    expect(PedidoEstruturadoSchema.safeParse(pedidoValido).success).toBe(true);
  });

  it('rejeita origem de especificação desconhecida', () => {
    const ruim = structuredClone(pedidoValido);
    ruim.itens[0].especificacoes = [{ nome: 'cor', valor: 'azul', origem: 'chute', trecho: '' }];
    expect(PedidoEstruturadoSchema.safeParse(ruim).success).toBe(false);
  });
});

describe('interpretarPedido', () => {
  it('devolve o pedido e o uso de tokens', async () => {
    const client = clienteFalso({ parsed_output: pedidoValido, stop_reason: 'end_turn', usage: { input_tokens: 100, output_tokens: 40 } });
    const r = await interpretarPedido('5 sacos de cimento', { client, modelo: 'modelo-teste' });
    expect(r.pedido).toEqual(pedidoValido);
    expect(r.uso).toEqual({ entrada: 100, saida: 40 });
    const chamada = client.messages.parse.mock.calls[0][0];
    expect(chamada.model).toBe('modelo-teste');
    expect(chamada.output_config.format.type).toBe('json_schema');
    expect(chamada.messages[0].content).toContain('<pedido>');
  });

  it('falha quando a IA recusa', async () => {
    const client = clienteFalso({ parsed_output: null, stop_reason: 'refusal' });
    await expect(interpretarPedido('x', { client })).rejects.toThrow('recusou');
  });

  it('falha quando a resposta é cortada por max_tokens', async () => {
    const client = clienteFalso({ parsed_output: null, stop_reason: 'max_tokens' });
    await expect(interpretarPedido('x', { client })).rejects.toThrow('max_tokens');
  });

  it('falha quando não há saída estruturada', async () => {
    const client = clienteFalso({ parsed_output: null, stop_reason: 'end_turn' });
    await expect(interpretarPedido('x', { client })).rejects.toThrow('saída estruturada');
  });

  it('rejeita pedido vazio sem chamar a API', async () => {
    const client = clienteFalso({});
    await expect(interpretarPedido('   ', { client })).rejects.toThrow('vazio');
    expect(client.messages.parse).not.toHaveBeenCalled();
  });
});
