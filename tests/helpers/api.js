import request from 'supertest';
import app from '../../src/app.js';
import { criarFornecedor, pool } from './db.js';

export const HOJE = '2026-12-14';
export const api = () => request(app);

// Guarda e restaura as dependências trocáveis do app entre os testes.
const original = { interpretador: app.locals.interpretador, hoje: app.locals.hoje };
export function restaurarApp() {
  app.locals.interpretador = original.interpretador;
  app.locals.hoje = () => HOJE;
  // O .env de quem desenvolve pode ter uma API_KEY (o config/database.js carrega o arquivo).
  // Os testes da API partem sempre sem chave; o teste de autenticação define a sua própria.
  delete process.env.API_KEY;
}
export function trocarInterpretador(fn) {
  app.locals.interpretador = fn;
}
export function trocarHoje(iso) {
  app.locals.hoje = () => iso;
}

export function interpretacaoPadrao(extra = {}) {
  return {
    itens: [
      { descricao: 'Cimento CP II-Z-32, saco de 50 kg', quantidadeInformada: true, quantidade: 20, unidade: 'saco',
        especificacoes: [{ nome: 'embalagem', valor: '50 kg', origem: 'texto', trecho: '50kg' }], faltando: [] },
      { descricao: 'Tijolo cerâmico 8 furos', quantidadeInformada: true, quantidade: 300, unidade: 'un', especificacoes: [], faltando: [] },
      { descricao: 'Treliça concretada', quantidadeInformada: true, quantidade: 12, unidade: 'm', especificacoes: [], faltando: ['modelo', 'altura'] }
    ],
    entregaLocal: 'Tabuleiro do Martins',
    prazo: '',
    perguntas: [{ topico: 'especificacao', item: 'Treliça concretada', texto: 'Qual o modelo e a altura da treliça?' }],
    avisos: [],
    ...extra
  };
}

export async function criarPedidoApi(extra = {}, texto = 'preciso de 20 sacos de cimento, 300 tijolo e 12m de treliça') {
  const r = await api().post('/api/pedidos').send({ texto, interpretacao: interpretacaoPadrao(extra), criadoPor: 'thays' });
  if (r.status !== 201) throw new Error(`Falha ao criar pedido: ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
}

export async function pedidoAprovadoApi(extra = {}) {
  const p = await criarPedidoApi(extra);
  const r = await api().post(`/api/pedidos/${p.id}/aprovar`).send({ aprovadoPor: 'thays' });
  if (r.status !== 200) throw new Error(`Falha ao aprovar: ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
}

export async function criarFornecedores(codigos = ['F01', 'F02', 'F03']) {
  for (const c of codigos) await criarFornecedor(c, { nome: `Fornecedor ${c}` });
}

// Cria o pedido aprovado, prepara os envios e marca todos como enviados.
export async function pedidoComEnviosEnviados(codigos = ['F01', 'F02', 'F03'], extra = {}) {
  await criarFornecedores(codigos);
  const pedido = await pedidoAprovadoApi(extra);
  const r = await api().post(`/api/pedidos/${pedido.id}/envios`).send({ fornecedores: codigos, canal: 'whatsapp' });
  if (r.status !== 201) throw new Error(`Falha ao preparar envios: ${r.status} ${JSON.stringify(r.body)}`);
  const envios = {};
  for (const e of r.body.envios) {
    const m = await api().patch(`/api/envios/${e.id}`).send({ status: 'enviado', responsavel: 'thays' });
    if (m.status !== 200) throw new Error(`Falha ao marcar envio: ${m.status} ${JSON.stringify(m.body)}`);
    envios[e.fornecedor.codigo] = m.body;
  }
  return { pedido, envios };
}

export function propostaPadrao({ cimento = 51, tijolo = 1.2, trelica = 16, tijoloUnidade = 'un', ...extra } = {}) {
  return {
    formato: 'pdf_sistema',
    itens: [
      { posicaoItem: 1, descricaoOriginal: 'CIMENTO CP-II Z32 50KG', quantidade: 20, unidadeDoPreco: 'saco', precoUnitario: cimento },
      { posicaoItem: 2, descricaoOriginal: 'TIJOLO 8 FUROS', quantidade: 300, unidadeDoPreco: tijoloUnidade, precoUnitario: tijolo },
      { posicaoItem: 3, descricaoOriginal: 'TRELICA CONCRETADA', quantidade: 12, unidadeDoPreco: 'm', precoUnitario: trelica }
    ],
    ...extra
  };
}

export async function registrarPropostaApi(envioId, corpo) {
  const r = await api().post(`/api/envios/${envioId}/propostas`).send(corpo);
  if (r.status !== 201) throw new Error(`Falha ao registrar proposta: ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
}

export { pool };
