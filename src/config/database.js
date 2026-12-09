import 'dotenv/config';
import pg from 'pg';

const { Pool } = pg;

const isTest = process.env.NODE_ENV === 'test';
const connectionString = isTest
  ? process.env.DATABASE_URL_TEST
  : process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error(
    isTest
      ? 'DATABASE_URL_TEST não foi definida no ambiente.'
      : 'DATABASE_URL não foi definida no ambiente.'
  );
}

export const pool = new Pool({
  connectionString,
  connectionTimeoutMillis: 5000,
  idleTimeoutMillis: 30000,
  max: 10
});

// Sem este listener, uma conexão ociosa que cai derruba o processo Node
pool.on('error', (error) => {
  console.error('Erro inesperado em conexão ociosa do PostgreSQL:', error.message);
});

export async function testDatabaseConnection() {
  const result = await pool.query(`
    SELECT
      current_database() AS database,
      current_user AS user,
      NOW() AS connected_at
  `);

  return result.rows[0];
}