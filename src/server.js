import 'dotenv/config';
import app from './app.js';
import { pool } from './config/database.js';

const PORT = process.env.PORT || 3000;

const server = app.listen(PORT, () => {
  console.log(`CotAI executando na porta ${PORT}`);
});

// Encerramento limpo: para de aceitar requisições e fecha o pool do banco
async function shutdown(signal) {
  console.log(`${signal} recebido. Encerrando o CotAI...`);

  // Garantia: se algo travar, força a saída após 10 segundos
  setTimeout(() => process.exit(1), 10000).unref();

  server.close(async () => {
    try {
      await pool.end();
      process.exit(0);
    } catch (error) {
      console.error('Erro ao encerrar o pool do banco:', error.message);
      process.exit(1);
    }
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));