import express from 'express';
import { pool } from './config/database.js';

const app = express();

app.disable('x-powered-by');
app.use(express.json());

// Verifica se a API está funcionando
app.get('/health', (req, res) => {
  return res.status(200).json({
    status: 'ok',
    application: 'CotAI',
    message: 'API funcionando corretamente'
  });
});

// Verifica se a API consegue acessar o PostgreSQL
app.get('/health/database', async (req, res) => {
  try {
    await pool.query('SELECT 1');

    return res.status(200).json({
      status: 'ok',
      application: 'CotAI',
      database: 'connected'
    });
  } catch (error) {
    // O detalhe vai para o log, nunca para o cliente
    console.error('Falha no health check do banco:', error.message);

    return res.status(503).json({
      status: 'error',
      application: 'CotAI',
      database: 'unavailable'
    });
  }
});

// Rota inexistente
app.use((req, res) => {
  return res.status(404).json({
    status: 'error',
    message: 'Rota não encontrada'
  });
});

// Tratamento global de erros (Express 5 também encaminha erros de handlers async)
app.use((err, req, res, next) => {
  const status = err.status ?? err.statusCode ?? 500;

  if (status >= 500) {
    console.error('Erro não tratado:', err);
  }

  return res.status(status).json({
    status: 'error',
    message: status >= 500 ? 'Erro interno do servidor' : 'Requisição inválida'
  });
});

export default app;