import { describe, it, expect, afterEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import { exigirChave } from '../src/middleware/auth.js';
import app from '../src/app.js';

const miniApp = express().use('/api', exigirChave, (req, res) => res.json({ ok: true }));
const guardado = { API_KEY: process.env.API_KEY, NODE_ENV: process.env.NODE_ENV };

afterEach(() => {
  for (const [k, v] of Object.entries(guardado)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

describe('proteção provisória por chave', () => {
  it('sem API_KEY configurada, aceita em desenvolvimento e teste', async () => {
    delete process.env.API_KEY;
    expect((await request(miniApp).get('/api/x')).status).toBe(200);
  });

  it('sem API_KEY configurada, recusa em produção', async () => {
    delete process.env.API_KEY;
    process.env.NODE_ENV = 'production';
    const r = await request(miniApp).get('/api/x');
    expect(r.status).toBe(503);
    expect(r.body.message).toContain('API_KEY');
  });

  it('com API_KEY configurada, exige o cabeçalho X-API-Key correto', async () => {
    process.env.API_KEY = 'segredo-de-teste';
    expect((await request(miniApp).get('/api/x')).status).toBe(401);
    expect((await request(miniApp).get('/api/x').set('X-API-Key', 'errada')).status).toBe(401);
    expect((await request(miniApp).get('/api/x').set('X-API-Key', 'segredo-de-teste')).status).toBe(200);
  });

  it('protege /api no app real, mas não o /health', async () => {
    process.env.API_KEY = 'segredo-de-teste';
    expect((await request(app).get('/api/fornecedores')).status).toBe(401);
    expect((await request(app).get('/health')).status).toBe(200);
  });

  it('não devolve a chave esperada na resposta de erro', async () => {
    process.env.API_KEY = 'segredo-de-teste';
    const r = await request(miniApp).get('/api/x');
    expect(JSON.stringify(r.body)).not.toContain('segredo-de-teste');
  });
});
