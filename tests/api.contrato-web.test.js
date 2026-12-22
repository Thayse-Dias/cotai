import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import fs from 'node:fs';
import { semearFornecedores } from '../src/modules/suppliers/suppliers.repository.js';
import { pool, prepararBanco, limparBanco, encerrarBanco } from './helpers/db.js';
import { api, restaurarApp } from './helpers/api.js';
import { EXEMPLOS } from '../web/js/exemplos.js';
import { fornecedor, pedidoCompleto } from './web/helpers.js';

// Contrato entre a interface e a API: os testes das telas usam dados falsos; este arquivo garante que
// os campos que as telas leem existem de verdade nas respostas da API (e que os exemplos da tela são aceitos).

const dados = JSON.parse(fs.readFileSync(new URL('../data/fornecedores-iniciais.json', import.meta.url), 'utf-8'));

// Caminhos de todas as chaves de um objeto: "itens.descricao", "verificacao.contato"...
// Em listas, junta as chaves de TODOS os elementos (o primeiro pode ter uma lista interna vazia).
function caminhos(valor, prefixo = '') {
  if (Array.isArray(valor)) return [...new Set(valor.flatMap((v) => caminhos(v, prefixo)))];
  if (valor && typeof valor === 'object') {
    return Object.entries(valor).flatMap(([k, v]) => [prefixo + k, ...caminhos(v, `${prefixo}${k}.`)]);
  }
  return [];
}
const faltando = (usadasPelaTela, respostaReal) => {
  const reais = new Set(caminhos(respostaReal));
  return caminhos(usadasPelaTela).filter((c) => !reais.has(c));
};

beforeAll(prepararBanco);
beforeEach(async () => {
  await limparBanco();
  restaurarApp();
  await semearFornecedores(pool, dados.fornecedores);
});
afterAll(encerrarBanco);

describe('contrato entre a interface e a API', () => {
  it('a API devolve todos os campos de fornecedor que a tela lê', async () => {
    const r = await api().get('/api/fornecedores');
    expect(faltando(fornecedor(), r.body.fornecedores[0])).toEqual([]);
    expect(r.body).toHaveProperty('total');
  });

  it('a API devolve todos os campos de pedido que as telas leem', async () => {
    const criado = await api().post('/api/pedidos').send({ texto: EXEMPLOS[0].texto, interpretacao: EXEMPLOS[0].interpretacao, criadoPor: 'thays' });
    expect(criado.status).toBe(201);
    const real = (await api().get(`/api/pedidos/${criado.body.id}`)).body;
    expect(faltando(pedidoCompleto(), real)).toEqual([]);
  });

  it('a lista de pedidos traz os campos que a tela lê', async () => {
    await api().post('/api/pedidos').send({ texto: EXEMPLOS[0].texto, interpretacao: EXEMPLOS[0].interpretacao });
    const r = await api().get('/api/pedidos');
    for (const campo of ['id', 'status', 'texto', 'itens', 'criadoEm']) expect(r.body.pedidos[0]).toHaveProperty(campo);
    expect(r.body).toHaveProperty('total');
  });

  it.each(EXEMPLOS.map((e) => [e.rotulo, e]))('o exemplo “%s” da tela é aceito pela API', async (_nome, ex) => {
    const r = await api().post('/api/pedidos').send({ texto: ex.texto, interpretacao: ex.interpretacao });
    expect(r.status).toBe(201);
    expect(r.body.itens).toHaveLength(ex.interpretacao.itens.length);
  });

  it('o exemplo sem quantidade não pode ser aprovado e o completo pode (regra visível na interface)', async () => {
    const [completo, semQtd] = [EXEMPLOS.find((e) => e.id === 'completo'), EXEMPLOS.find((e) => e.id === 'sem-quantidade')];
    const a = await api().post('/api/pedidos').send({ texto: semQtd.texto, interpretacao: semQtd.interpretacao });
    expect((await api().post(`/api/pedidos/${a.body.id}/aprovar`).send({ aprovadoPor: 'thays' })).status).toBe(409);
    const b = await api().post('/api/pedidos').send({ texto: completo.texto, interpretacao: completo.interpretacao });
    expect((await api().post(`/api/pedidos/${b.body.id}/aprovar`).send({ aprovadoPor: 'thays' })).status).toBe(200);
  });

  it('os erros de validação trazem a mensagem e os detalhes que a tela mostra', async () => {
    const r = await api().post('/api/pedidos').send({ texto: '' });
    expect(r.status).toBe(400);
    expect(r.body).toHaveProperty('message');
    expect(r.body.detalhes[0]).toHaveProperty('campo');
    expect(r.body.detalhes[0]).toHaveProperty('mensagem');
  });
});
