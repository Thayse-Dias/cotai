
import 'dotenv/config';

import { pool, testDatabaseConnection } from '../src/config/database.js';

async function main() {
  try {
    const connection = await testDatabaseConnection();

    console.log('Conexão com PostgreSQL estabelecida!');
    console.log('Banco:', connection.database);
    console.log('Usuário:', connection.user);
    console.log('Data da conexão:', connection.connected_at);

  } catch (error) {
    console.error('Falha na conexão com PostgreSQL:', error.message);
    process.exitCode = 1;

  } finally {
    await pool.end();
  }
}

main();
