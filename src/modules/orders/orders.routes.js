import { Router } from 'express';
import { pool } from '../../config/database.js';
import { validar, idDaRota } from '../../http/validate.js';
import {
  criarPedidoSchema, atualizarPedidoSchema, atualizarItemSchema, responderPerguntaSchema, aprovarPedidoSchema,
  criarEnviosSchema, atualizarEnvioSchema, registrarPropostaSchema, resolverAmbiguidadeSchema, aprovarCompraSchema,
  filtroPedidosSchema, criterioSchema
} from './orders.schemas.js';
import {
  criarPedido, obterPedido, listarPedidos, atualizarPedido, atualizarItem, responderPergunta, aprovarPedido,
  prepararEnvios, listarEnvios, atualizarEnvio, registrarProposta, listarAmbiguidades, resolverAmbiguidade,
  compararPedido, aprovarCompra
} from './orders.service.js';

export const ordersRouter = Router();

// ---------- pedidos ----------
ordersRouter.post('/pedidos', async (req, res) => {
  const d = validar(criarPedidoSchema, req.body);
  let interpretacao = d.interpretacao;
  let modelo = null;
  if (!interpretacao) {
    const r = await req.app.locals.interpretador(d.texto);
    interpretacao = r.pedido;
    modelo = r.modelo ?? null;
  }
  res.status(201).json(await criarPedido(pool, { texto: d.texto, interpretacao, criadoPor: d.criadoPor, modelo }));
});

ordersRouter.get('/pedidos', async (req, res) => {
  const f = validar(filtroPedidosSchema, req.query);
  const pedidos = await listarPedidos(pool, f);
  res.json({ total: pedidos.length, pedidos });
});

ordersRouter.get('/pedidos/:id', async (req, res) => {
  res.json(await obterPedido(pool, idDaRota(req.params.id, 'pedido')));
});

ordersRouter.patch('/pedidos/:id', async (req, res) => {
  res.json(await atualizarPedido(pool, idDaRota(req.params.id, 'pedido'), validar(atualizarPedidoSchema, req.body)));
});

ordersRouter.patch('/pedidos/:id/itens/:posicao', async (req, res) => {
  const id = idDaRota(req.params.id, 'pedido');
  const posicao = idDaRota(req.params.posicao, 'item');
  res.json(await atualizarItem(pool, id, posicao, validar(atualizarItemSchema, req.body)));
});

ordersRouter.patch('/pedidos/:id/perguntas/:perguntaId', async (req, res) => {
  const id = idDaRota(req.params.id, 'pedido');
  const perguntaId = idDaRota(req.params.perguntaId, 'pergunta');
  res.json(await responderPergunta(pool, id, perguntaId, validar(responderPerguntaSchema, req.body).resposta));
});

ordersRouter.post('/pedidos/:id/aprovar', async (req, res) => {
  const id = idDaRota(req.params.id, 'pedido');
  res.json(await aprovarPedido(pool, id, validar(aprovarPedidoSchema, req.body).aprovadoPor));
});

// ---------- envios ----------
ordersRouter.post('/pedidos/:id/envios', async (req, res) => {
  const id = idDaRota(req.params.id, 'pedido');
  res.status(201).json(await prepararEnvios(pool, id, validar(criarEnviosSchema, req.body)));
});

ordersRouter.get('/pedidos/:id/envios', async (req, res) => {
  const envios = await listarEnvios(pool, idDaRota(req.params.id, 'pedido'));
  res.json({ total: envios.length, envios });
});

ordersRouter.patch('/envios/:id', async (req, res) => {
  res.json(await atualizarEnvio(pool, idDaRota(req.params.id, 'envio'), validar(atualizarEnvioSchema, req.body)));
});

// ---------- propostas e ambiguidades ----------
ordersRouter.post('/envios/:id/propostas', async (req, res) => {
  const id = idDaRota(req.params.id, 'envio');
  res.status(201).json(await registrarProposta(pool, id, validar(registrarPropostaSchema, req.body)));
});

ordersRouter.get('/propostas/:id/ambiguidades', async (req, res) => {
  const ambiguidades = await listarAmbiguidades(pool, idDaRota(req.params.id, 'proposta'));
  res.json({ total: ambiguidades.length, ambiguidades });
});

ordersRouter.patch('/ambiguidades/:id/resolver', async (req, res) => {
  res.json(await resolverAmbiguidade(pool, idDaRota(req.params.id, 'ambiguidade'), validar(resolverAmbiguidadeSchema, req.body)));
});

// ---------- comparação e aprovação da compra ----------
ordersRouter.get('/pedidos/:id/comparacao', async (req, res) => {
  const id = idDaRota(req.params.id, 'pedido');
  const { criterio } = validar(criterioSchema, req.query);
  res.json(await compararPedido(pool, id, { criterio, hoje: req.app.locals.hoje() }));
});

ordersRouter.post('/pedidos/:id/aprovar-compra', async (req, res) => {
  const id = idDaRota(req.params.id, 'pedido');
  const d = validar(aprovarCompraSchema, req.body);
  res.json(await aprovarCompra(pool, id, d, { hoje: req.app.locals.hoje() }));
});
