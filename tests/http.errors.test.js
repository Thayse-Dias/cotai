import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { tratarErros } from '../src/http/error-handler.js';
import { HttpError, conflito, naoEncontrado } from '../src/http/errors.js';
import { validar, idDaRota } from '../src/http/validate.js';
import { z } from 'zod';

// App mínimo: cada rota lança um tipo de erro e o tratador global responde.
function appCom(erro) {
  return express().get('/x', () => { throw erro; }).use(tratarErros);
}
const pegar = (erro) => request(appCom(erro)).get('/x');

describe('tratamento de erros', () => {
  it('devolve erros de negócio com status, código e detalhes', async () => {
    const r = await pegar(conflito('Já existe.', [{ campo: 'a' }]));
    expect(r.status).toBe(409);
    expect(r.body).toEqual({ status: 'error', codigo: 'conflito', message: 'Já existe.', detalhes: [{ campo: 'a' }] });
    expect((await pegar(naoEncontrado('Nada aqui.'))).status).toBe(404);
  });

  it('esconde nomes de tabela e de constraint nos erros de integridade do banco', async () => {
    const erro = Object.assign(new Error('new row for relation "pedidos" violates check constraint "pedido_aprovacao_obrigatoria"'),
      { code: '23514', constraint: 'pedido_aprovacao_obrigatoria' });
    const r = await pegar(erro);
    expect(r.status).toBe(409);
    expect(r.body.message).toBe('A operação viola uma regra de integridade dos dados.');
    expect(JSON.stringify(r.body)).not.toMatch(/pedidos|pedido_aprovacao_obrigatoria|violates/);
  });

  it('mostra a mensagem das nossas regras de gatilho, que não têm constraint', async () => {
    const erro = Object.assign(new Error('O pedido 7 ainda não foi aprovado por uma pessoa: não pode ser enviado a fornecedores.'), { code: '23514' });
    const r = await pegar(erro);
    expect(r.status).toBe(409);
    expect(r.body.message).toContain('aprovado por uma pessoa');
  });

  it('trata valor fora do formato como 400 sem expor o detalhe', async () => {
    const r = await pegar(Object.assign(new Error('numeric field overflow: precision 12, scale 2'), { code: '22003' }));
    expect(r.status).toBe(400);
    expect(JSON.stringify(r.body)).not.toContain('precision');
  });

  it('esconde erros inesperados atrás de uma mensagem genérica e registra no log', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const r = await pegar(new Error('senha do banco = 123 em /home/app/src/x.js'));
    expect(r.status).toBe(500);
    expect(r.body).toEqual({ status: 'error', message: 'Erro interno do servidor' });
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it('não confunde erro de rede (ECONNREFUSED) com erro do PostgreSQL', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const r = await pegar(Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }));
    expect(r.status).toBe(500);
    log.mockRestore();
  });
});

describe('validação', () => {
  it('lista os campos inválidos', () => {
    const schema = z.strictObject({ nome: z.string().min(2), idade: z.number() });
    try {
      validar(schema, { nome: 'a', idade: 'x', extra: 1 });
      throw new Error('deveria falhar');
    } catch (e) {
      expect(e).toBeInstanceOf(HttpError);
      expect(e.status).toBe(400);
      expect(e.detalhes.map((d) => d.campo).sort()).toEqual(['(raiz)', 'idade', 'nome']);
    }
  });

  it('aceita só ids inteiros positivos', () => {
    expect(idDaRota('12')).toBe(12);
    for (const ruim of ['0', '-1', '1.5', 'abc', '', '1e3', '12345678901234567890']) {
      expect(() => idDaRota(ruim), ruim).toThrow('inteiro positivo');
    }
  });
});
