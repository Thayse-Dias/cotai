import { describe, it, expect, afterAll } from 'vitest';
import { pool, testDatabaseConnection } from '../src/config/database.js';

describe('Integração com PostgreSQL', () => {
  it('deve conectar ao banco de testes e nunca ao de desenvolvimento', async () => {
    const connection = await testDatabaseConnection();

    expect(connection.database).toBe('cotai_test');
    expect(connection.user).toBe('cotai_app');
    expect(connection.connected_at).toBeDefined();
  });

  it('deve executar uma consulta SQL no PostgreSQL', async () => {
    const result = await pool.query('SELECT 1 AS resultado');

    expect(result.rows[0].resultado).toBe(1);
  });
});

afterAll(async () => {
  await pool.end();
});