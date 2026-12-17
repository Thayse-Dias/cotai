import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { pool, prepararBanco, limparBanco, encerrarBanco } from './helpers/db.js';
import { api, restaurarApp, trocarInterpretador, interpretacaoPadrao, criarPedidoApi } from './helpers/api.js';
import { HttpError } from '../src/http/errors.js';

beforeAll(prepararBanco);
beforeEach(async () => {
  await limparBanco();
  restaurarApp();
});
afterAll(encerrarBanco);

const semQuantidade = () => interpretacaoPadrao({
  itens: [{ descricao: 'Tubo de esgoto', quantidadeInformada: false, quantidade: 0, unidade: '', especificacoes: [], faltando: ['série'] }],
  perguntas: [{ topico: 'quantidade', item: 'Tubo de esgoto', texto: 'Quantas barras?' }]
});

describe('POST /api/pedidos', () => {
  it('cria o pedido a partir de uma interpretação pronta, com itens, chaves e perguntas ligadas ao item', async () => {
    const r = await api().post('/api/pedidos').send({ texto: 'preciso de cimento, tijolo e treliça', interpretacao: interpretacaoPadrao(), criadoPor: 'thays' });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ status: 'interpretado', entregaLocal: 'Tabuleiro do Martins', criadoPor: 'thays' });
    expect(r.body.itens).toHaveLength(3);
    expect(r.body.itens[2]).toMatchObject({ posicao: 3, quantidade: 12, unidade: 'm', quantidadeInformada: true });
    expect(new Set(r.body.itens.map((i) => i.chave)).size).toBe(3);
    expect(r.body.perguntas[0]).toMatchObject({ topico: 'especificacao', itemPosicao: 3, resposta: null });
    const log = await pool.query(`SELECT ator, acao FROM audit_log WHERE entidade = 'pedido'`);
    expect(log.rows).toEqual([{ ator: 'thays', acao: 'pedido_criado' }]);
  });

  it('guarda quantidade não informada como nula (nunca assume quantidade)', async () => {
    const r = await api().post('/api/pedidos').send({ texto: 'tubo esgoto 100 3m', interpretacao: semQuantidade() });
    expect(r.status).toBe(201);
    expect(r.body.itens[0]).toMatchObject({ quantidadeInformada: false, quantidade: null });
  });

  it('recusa texto vazio, campo desconhecido e interpretação malformada', async () => {
    expect((await api().post('/api/pedidos').send({ texto: '   ' })).status).toBe(400);
    expect((await api().post('/api/pedidos').send({ texto: 'x', preco: 10 })).status).toBe(400);
    const ruim = interpretacaoPadrao();
    ruim.itens[0].especificacoes = [{ nome: 'cor', valor: 'azul', origem: 'chute', trecho: '' }];
    const r = await api().post('/api/pedidos').send({ texto: 'x', interpretacao: ruim });
    expect(r.status).toBe(400);
    expect(r.body.detalhes.some((d) => d.campo.includes('origem'))).toBe(true);
  });

  it('recusa interpretação sem itens (422) e quantidade informada igual a zero (400)', async () => {
    const vazio = await api().post('/api/pedidos').send({ texto: 'x', interpretacao: interpretacaoPadrao({ itens: [] }) });
    expect(vazio.status).toBe(422);
    const zero = interpretacaoPadrao();
    zero.itens[0].quantidade = 0;
    expect((await api().post('/api/pedidos').send({ texto: 'x', interpretacao: zero })).status).toBe(400);
  });

  it('sem interpretação e sem chave da IA, responde 503 com instrução clara', async () => {
    const guardada = process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    try {
      const r = await api().post('/api/pedidos').send({ texto: 'tubo esgoto 100' });
      expect(r.status).toBe(503);
      expect(r.body.message).toContain('interpretacao');
    } finally {
      if (guardada !== undefined) process.env.ANTHROPIC_API_KEY = guardada;
    }
  });

  it('usa o interpretador quando não vem interpretação e guarda o modelo', async () => {
    trocarInterpretador(async (texto) => ({ pedido: interpretacaoPadrao(), modelo: 'modelo-falso' }));
    const r = await api().post('/api/pedidos').send({ texto: 'cimento, tijolo e treliça' });
    expect(r.status).toBe(201);
    expect(r.body.modeloIa).toBe('modelo-falso');
  });

  it('repassa a indisponibilidade da IA sem vazar detalhes', async () => {
    trocarInterpretador(async () => {
      throw new HttpError(503, 'Interpretação automática indisponível: verifique a chave e o crédito da API.', { codigo: 'indisponivel' });
    });
    const r = await api().post('/api/pedidos').send({ texto: 'x' });
    expect(r.status).toBe(503);
    expect(r.body.codigo).toBe('indisponivel');
  });
});

describe('consulta de pedidos', () => {
  it('devolve um pedido, 404 e 400 para id inválido', async () => {
    const p = await criarPedidoApi();
    expect((await api().get(`/api/pedidos/${p.id}`)).body.id).toBe(p.id);
    expect((await api().get('/api/pedidos/999999')).status).toBe(404);
    expect((await api().get('/api/pedidos/abc')).status).toBe(400);
  });

  it('lista e filtra por status, com limite', async () => {
    await criarPedidoApi();
    const b = await criarPedidoApi();
    await api().post(`/api/pedidos/${b.id}/aprovar`).send({ aprovadoPor: 'thays' });
    const todos = await api().get('/api/pedidos');
    expect(todos.body.total).toBe(2);
    expect(todos.body.pedidos[0].id).toBe(b.id); // mais recente primeiro
    const aprovados = await api().get('/api/pedidos?status=aprovado');
    expect(aprovados.body.pedidos.map((p) => p.id)).toEqual([b.id]);
    expect((await api().get('/api/pedidos?limite=1')).body.total).toBe(1);
    expect((await api().get('/api/pedidos?status=pago')).status).toBe(400);
  });
});

describe('edição antes da aprovação', () => {
  it('atualiza entrega, quantidade do item e resposta de pergunta', async () => {
    const p = await criarPedidoApi();
    const a = await api().patch(`/api/pedidos/${p.id}`).send({ entregaLocal: 'Jatiúca', prazo: 'até 48 h' });
    expect(a.body).toMatchObject({ entregaLocal: 'Jatiúca', prazo: 'até 48 h' });
    const b = await api().patch(`/api/pedidos/${p.id}/itens/1`).send({ quantidade: 25.5, unidade: 'saco' });
    expect(b.body.itens[0]).toMatchObject({ quantidade: 25.5, quantidadeInformada: true });
    const c = await api().patch(`/api/pedidos/${p.id}/perguntas/${p.perguntas[0].id}`).send({ resposta: 'H12' });
    expect(c.body.perguntas[0]).toMatchObject({ resposta: 'H12' });
    expect(c.body.perguntas[0].respondidaEm).not.toBeNull();
  });

  it('devolve 404 para item e pergunta de outro pedido e 400 para corpo inválido', async () => {
    const p1 = await criarPedidoApi();
    const p2 = await criarPedidoApi();
    expect((await api().patch(`/api/pedidos/${p1.id}/itens/9`).send({ quantidade: 1 })).status).toBe(404);
    expect((await api().patch(`/api/pedidos/${p2.id}/perguntas/${p1.perguntas[0].id}`).send({ resposta: 'H8' })).status).toBe(404);
    expect((await api().patch(`/api/pedidos/${p1.id}/itens/1`).send({ quantidade: -3 })).status).toBe(400);
    expect((await api().patch(`/api/pedidos/${p1.id}`).send({})).status).toBe(400);
  });
});

describe('POST /api/pedidos/:id/aprovar', () => {
  it('recusa aprovar com item sem quantidade, listando os itens', async () => {
    const p = await api().post('/api/pedidos').send({ texto: 'tubo', interpretacao: semQuantidade() });
    const r = await api().post(`/api/pedidos/${p.body.id}/aprovar`).send({ aprovadoPor: 'thays' });
    expect(r.status).toBe(409);
    expect(r.body.detalhes).toEqual([{ posicao: 1, descricao: 'Tubo de esgoto' }]);
  });

  it('aprova depois de informar a quantidade e registra quem aprovou', async () => {
    const p = await api().post('/api/pedidos').send({ texto: 'tubo', interpretacao: semQuantidade() });
    await api().patch(`/api/pedidos/${p.body.id}/itens/1`).send({ quantidade: 10, unidade: 'barra' });
    const r = await api().post(`/api/pedidos/${p.body.id}/aprovar`).send({ aprovadoPor: 'thays' });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ status: 'aprovado', aprovadoPor: 'thays' });
    expect(r.body.aprovadoEm).not.toBeNull();
  });

  it('não aprova duas vezes nem permite editar depois de aprovado', async () => {
    const p = await criarPedidoApi();
    await api().post(`/api/pedidos/${p.id}/aprovar`).send({ aprovadoPor: 'thays' });
    expect((await api().post(`/api/pedidos/${p.id}/aprovar`).send({ aprovadoPor: 'thays' })).status).toBe(409);
    expect((await api().patch(`/api/pedidos/${p.id}`).send({ prazo: 'hoje' })).status).toBe(409);
    expect((await api().patch(`/api/pedidos/${p.id}/itens/1`).send({ quantidade: 1 })).status).toBe(409);
  });

  it('exige o nome de quem aprova', async () => {
    const p = await criarPedidoApi();
    expect((await api().post(`/api/pedidos/${p.id}/aprovar`).send({})).status).toBe(400);
    expect((await api().post(`/api/pedidos/${p.id}/aprovar`)).status).toBe(400);
    expect((await api().post('/api/pedidos/999999/aprovar').send({ aprovadoPor: 'thays' })).status).toBe(404);
  });
});
