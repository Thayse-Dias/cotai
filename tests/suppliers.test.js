import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import fs from 'node:fs';
import { normalizarCnpj, cnpjValido, formatarCnpj } from '../src/modules/suppliers/cnpj.js';
import { semearFornecedores, listarFornecedores, buscarFornecedor, atualizarVerificacao } from '../src/modules/suppliers/suppliers.repository.js';
import { pool, prepararBanco, limparBanco, encerrarBanco } from './helpers/db.js';

const dados = JSON.parse(fs.readFileSync(new URL('../data/fornecedores-iniciais.json', import.meta.url), 'utf-8'));
const fornecedores = dados.fornecedores;

beforeAll(prepararBanco);
beforeEach(limparBanco);
afterAll(encerrarBanco);

describe('CNPJ', () => {
  it('normaliza e formata', () => {
    expect(normalizarCnpj('04.112.582/0001-59')).toBe('04112582000159');
    expect(normalizarCnpj('  ')).toBeNull();
    expect(normalizarCnpj(null)).toBeNull();
    expect(formatarCnpj('04112582000159')).toBe('04.112.582/0001-59');
    expect(formatarCnpj('123')).toBeNull();
  });

  it('valida os dígitos verificadores, sem provar que a empresa existe', () => {
    expect(cnpjValido('04.112.582/0001-59')).toBe(true);
    expect(cnpjValido('04112582000158')).toBe(false);
    expect(cnpjValido('11111111111111')).toBe(false);
    expect(cnpjValido('1234')).toBe(false);
    expect(cnpjValido('')).toBe(false);
  });
});

describe('arquivo de carga inicial', () => {
  it('traz os 10 fornecedores com códigos únicos e todos não verificados, exceto a capacidade da Bento', () => {
    expect(fornecedores).toHaveLength(10);
    expect(new Set(fornecedores.map((f) => f.codigo)).size).toBe(10);
    expect(fornecedores.filter((f) => f.verificacaoExistencia !== 'pendente' || f.verificacaoContato !== 'pendente')).toHaveLength(0);
    expect(fornecedores.filter((f) => f.verificacaoCapacidade === 'confirmada').map((f) => f.codigo)).toEqual(['F01']);
  });
});

describe('semearFornecedores', () => {
  it('insere os 10 e, rodando de novo, não insere nada', async () => {
    const r1 = await semearFornecedores(pool, fornecedores);
    expect(r1.inseridos).toHaveLength(10);
    const r2 = await semearFornecedores(pool, fornecedores);
    expect(r2.inseridos).toHaveLength(0);
    expect(r2.jaExistiam).toHaveLength(10);
  });

  it('guarda o CNPJ da Bento só com dígitos e começa em verificação', async () => {
    await semearFornecedores(pool, fornecedores);
    const bento = await buscarFornecedor(pool, 'F01');
    expect(bento).toMatchObject({ nome: 'Bento Construções', cnpj: '04112582000159', status_geral: 'em_verificacao' });
  });

  it('não sobrescreve o estado de verificação ao semear de novo', async () => {
    await semearFornecedores(pool, fornecedores);
    await atualizarVerificacao(pool, 'F05', { contato: 'ok', responsavel: 'thays' });
    await semearFornecedores(pool, fornecedores);
    expect((await buscarFornecedor(pool, 'F05')).verificacao_contato).toBe('ok');
  });

  it('recusa CNPJ com dígitos verificadores errados', async () => {
    await expect(semearFornecedores(pool, [{ ...fornecedores[0], cnpj: '04112582000158' }])).rejects.toThrow('CNPJ inválido');
  });
});

describe('listarFornecedores', () => {
  it('filtra por categoria e por status', async () => {
    await semearFornecedores(pool, fornecedores);
    const homeCenters = await listarFornecedores(pool, { categoria: 'home_center' });
    expect(homeCenters.map((f) => f.codigo)).toEqual(['F04', 'F06', 'F09']);
    const emVerificacao = await listarFornecedores(pool, { status: 'em_verificacao' });
    expect(emVerificacao.map((f) => f.codigo)).toEqual(['F01']);
    expect(await listarFornecedores(pool, { status: 'verificado' })).toEqual([]);
  });
});

describe('atualizarVerificacao', () => {
  it('atualiza as etapas, recalcula o status e registra na auditoria', async () => {
    await semearFornecedores(pool, fornecedores);
    const r = await atualizarVerificacao(pool, 'F01', { existencia: 'ok', contato: 'ok', responsavel: 'thays' });
    expect(r.status_geral).toBe('verificado'); // capacidade já estava confirmada pelo orçamento
    expect(r.responsavel).toBe('thays');
    const log = await pool.query(`SELECT ator, acao, entidade_id, detalhes FROM audit_log WHERE entidade = 'fornecedor'`);
    expect(log.rows).toHaveLength(1);
    expect(log.rows[0]).toMatchObject({ ator: 'thays', acao: 'verificacao_atualizada', entidade_id: 'F01' });
    expect(log.rows[0].detalhes.antes.status_geral).toBe('em_verificacao');
    expect(log.rows[0].detalhes.statusDepois).toBe('verificado');
  });

  it('marca como inativo quando a existência falha', async () => {
    await semearFornecedores(pool, fornecedores);
    const r = await atualizarVerificacao(pool, 'F08', { existencia: 'falhou', responsavel: 'thays' });
    expect(r.status_geral).toBe('inativo');
  });

  it('recusa valor inválido, falta de responsável e fornecedor inexistente, sem gravar auditoria', async () => {
    await semearFornecedores(pool, fornecedores);
    await expect(atualizarVerificacao(pool, 'F01', { contato: 'talvez', responsavel: 'thays' })).rejects.toThrow('Valor inválido');
    await expect(atualizarVerificacao(pool, 'F01', { contato: 'ok', responsavel: ' ' })).rejects.toThrow('responsavel');
    await expect(atualizarVerificacao(pool, 'F99', { contato: 'ok', responsavel: 'thays' })).rejects.toThrow('não encontrado');
    expect((await pool.query('SELECT count(*)::int AS n FROM audit_log')).rows[0].n).toBe(0);
  });
});
