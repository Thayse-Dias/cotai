
import {
  describe,
  it,
  expect,
  vi,
  afterEach,
  afterAll
} from 'vitest';

import request from 'supertest';
import app from '../src/app.js';
import { pool } from '../src/config/database.js';

describe('GET /health/database', () => {

  it('deve retornar 200 quando o PostgreSQL estiver disponível', async () => {
    const response = await request(app).get('/health/database');

    expect(response.status).toBe(200);

    expect(response.body).toEqual({
      status: 'ok',
      application: 'CotAI',
      database: 'connected'
    });
  });

  it('deve retornar 503 quando o PostgreSQL estiver indisponível', async () => {
    vi.spyOn(pool, 'query').mockRejectedValueOnce(
      new Error('Falha simulada de conexão')
    );

    const response = await request(app).get('/health/database');

    expect(response.status).toBe(503);

    expect(response.body).toEqual({
      status: 'error',
      application: 'CotAI',
      database: 'unavailable'
    });
  });

});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await pool.end();
});
