import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import fs from 'node:fs';
import { semearFornecedores } from '../src/modules/suppliers/suppliers.repository.js';
import { pool, prepararBanco, limparBanco, encerrarBanco } from './helpers/db.js';
import { api, restaurarApp } from './helpers/api.js';

const dados = JSON.parse(fs.readFileSync(new URL('../data/fornecedores-iniciais.json', import.meta.url), 'utf-8'));

beforeAll(prepararBanco);
beforeEach(async () => {
  await limparBanco();
  restaurarApp();
  await semearFornecedores(pool, dados.fornecedores);
});
afterAll(encerrarBanco);

describe('GET /api/fornecedores', () => {
  it('lista os 10 fornecedores em formato camelCase, com datas em AAAA-MM-DD', async () => {
    const r = await api().get('/api/fornecedores');
    expect(r.status).toBe(200);
    expect(r.body.total).toBe(10);
    const bento = r.body.fornecedores.find((f) => f.codigo === 'F01');
    expect(bento).toMatchObject({ nome: 'Bento Construções', cnpj: '04112582000159', statusGeral: 'em_verificacao', categoria: 'construcao_geral' });
    expect(bento.verificacao).toEqual({ existencia: 'pendente', contato: 'pendente', capacidade: 'confirmada' });
    expect(bento.dataCadastro).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(bento.id).toBeUndefined(); // o código é o identificador público
  });

  it('filtra por categoria e por status', async () => {
    const hc = await api().get('/api/fornecedores?categoria=home_center');
    expect(hc.body.fornecedores.map((f) => f.codigo)).toEqual(['F04', 'F06', 'F09']);
    const ev = await api().get('/api/fornecedores?status=em_verificacao');
    expect(ev.body.fornecedores.map((f) => f.codigo)).toEqual(['F01']);
  });

  it('recusa filtro inválido e parâmetro desconhecido', async () => {
    const a = await api().get('/api/fornecedores?categoria=padaria');
    expect(a.status).toBe(400);
    expect(a.body.detalhes[0].campo).toBe('categoria');
    expect((await api().get('/api/fornecedores?cor=azul')).status).toBe(400);
  });
});

describe('GET /api/fornecedores/:codigo', () => {
  it('devolve o fornecedor, 404 se não existir e 400 para código malformado', async () => {
    const ok = await api().get('/api/fornecedores/F05');
    expect(ok.status).toBe(200);
    expect(ok.body.nome).toBe('Central dos Parafusos');
    expect((await api().get('/api/fornecedores/F99')).status).toBe(404);
    expect((await api().get('/api/fornecedores/abc')).status).toBe(400);
  });
});

describe('PATCH /api/fornecedores/:codigo/verificacao', () => {
  it('atualiza a verificação, recalcula o status e registra a auditoria', async () => {
    const r = await api().patch('/api/fornecedores/F01/verificacao').send({ existencia: 'ok', contato: 'ok', responsavel: 'thays' });
    expect(r.status).toBe(200);
    expect(r.body.statusGeral).toBe('verificado');
    expect(r.body.responsavel).toBe('thays');
    const log = await pool.query(`SELECT ator, acao FROM audit_log WHERE entidade = 'fornecedor' AND entidade_id = 'F01'`);
    expect(log.rows).toEqual([{ ator: 'thays', acao: 'verificacao_atualizada' }]);
  });

  it('recusa corpo vazio, sem responsável, campo desconhecido e valor inválido', async () => {
    const v = (corpo) => api().patch('/api/fornecedores/F01/verificacao').send(corpo);
    expect((await v({})).status).toBe(400);
    expect((await v({ contato: 'ok' })).status).toBe(400);
    expect((await v({ contato: 'ok', responsavel: 'thays', status_geral: 'verificado' })).status).toBe(400);
    expect((await v({ contato: 'talvez', responsavel: 'thays' })).status).toBe(400);
  });

  it('devolve 404 para fornecedor inexistente', async () => {
    const r = await api().patch('/api/fornecedores/F99/verificacao').send({ contato: 'ok', responsavel: 'thays' });
    expect(r.status).toBe(404);
  });

  it('não vaza detalhes do banco nos erros', async () => {
    const r = await api().patch('/api/fornecedores/F01/verificacao').send({ contato: 'ok', responsavel: 'x'.repeat(500) });
    expect(r.status).toBe(400);
    expect(JSON.stringify(r.body)).not.toMatch(/relation|constraint|SELECT|INSERT/i);
  });
});
