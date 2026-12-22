import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import app from '../src/app.js';
import { executarDemo } from '../scripts/demo/fluxo.js';
import { pool, prepararBanco, encerrarBanco } from './helpers/db.js';
import { restaurarApp } from './helpers/api.js';

beforeAll(prepararBanco);
beforeEach(restaurarApp);
afterAll(encerrarBanco);

describe('demonstração do fluxo completo', () => {
  it('percorre todas as etapas e termina com a compra aprovada e o pedido encerrado', async () => {
    const linhas = [];
    const r = await executarDemo({ app, pool, saida: (t = '') => linhas.push(String(t)), chave: undefined });
    expect(r).toMatchObject({ statusFinal: 'encerrado', recomendado: 'Centro de Materiais C (fictício)', valorRecomendado: 1566 });
    expect(r.ranking).toHaveLength(3);
    expect(r.totalAuditoria).toBeGreaterThanOrEqual(10);
    const texto = linhas.join('\n').replace(/\u00a0/g, ' '); // o formato do real usa espaço não separável
    expect(texto).toContain('Recusado como esperado (409): aprovar pedido sem quantidade');
    expect(texto).toContain('preparar envio de pedido não aprovado');
    expect(texto).toContain('aprovar proposta A com ambiguidade pendente');
    expect(texto).toContain('R$ 1.150,00 por milheiro virou R$ 1,15 por unidade');
    expect(texto).toContain('Todos os dados desta demonstração são fictícios');
    expect(texto).toContain('• 20 sacos de Cimento');
    expect(texto).not.toContain('sistema  ');
    expect(texto).not.toContain('Bento');
  });

  it('recusa rodar fora de um banco de teste', async () => {
    const falso = { query: async () => ({ rows: [{ banco: 'cotai_db' }] }) };
    await expect(executarDemo({ app, pool: falso })).rejects.toThrow('Recusado');
  });

  it('funciona também quando a API exige chave', async () => {
    process.env.API_KEY = 'chave-da-demonstracao';
    try {
      const r = await executarDemo({ app, pool, saida: () => {}, chave: 'chave-da-demonstracao' });
      expect(r.statusFinal).toBe('encerrado');
    } finally {
      delete process.env.API_KEY;
    }
  });
});
