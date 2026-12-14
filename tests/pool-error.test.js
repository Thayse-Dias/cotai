import { describe, it, expect, vi, afterEach, afterAll } from 'vitest';
import { pool } from '../src/config/database.js';

describe('Pool do PostgreSQL', () => {
  it('deve registrar em log um erro de conexão ociosa sem derrubar o processo', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(() => pool.emit('error', new Error('Conexão ociosa caiu'))).not.toThrow();
    expect(spy).toHaveBeenCalledWith(
      'Erro inesperado em conexão ociosa do PostgreSQL:',
      'Conexão ociosa caiu'
    );
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await pool.end();
});