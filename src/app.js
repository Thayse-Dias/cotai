import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from './config/database.js';
import { HttpError, indisponivel } from './http/errors.js';
import { tratarErros } from './http/error-handler.js';
import { exigirChave } from './middleware/auth.js';
import { fornecedoresRouter } from './modules/suppliers/suppliers.routes.js';
import { ordersRouter } from './modules/orders/orders.routes.js';
import { interpretarPedido } from './modules/interpreter/interpreter.service.js';
import { ehErroFatal } from './modules/interpreter/interpreter.errors.js';

const app = express();
const pastaWeb = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');

app.disable('x-powered-by');
app.use(express.json());

// Dependências que os testes podem trocar por versões falsas.
app.locals.interpretador = async (texto) => {
  if (!process.env.ANTHROPIC_API_KEY) {
    throw indisponivel('Interpretação automática indisponível: configure ANTHROPIC_API_KEY ou envie a interpretação pronta no campo “interpretacao”.');
  }
  try {
    return await interpretarPedido(texto);
  } catch (erro) {
    if (ehErroFatal(erro)) {
      throw indisponivel('Interpretação automática indisponível: verifique a chave e o crédito da API.');
    }
    console.error('Falha ao interpretar o pedido:', erro.message);
    throw new HttpError(502, 'A IA não conseguiu interpretar o pedido. Tente reescrevê-lo.', { codigo: 'ia_falhou' });
  }
};
// Data de hoje (AAAA-MM-DD) no fuso de Maceió, usada para validar a validade das propostas.
app.locals.hoje = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Maceio' }).format(new Date());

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

// API de negócio (protegida pela chave provisória)
app.use('/api', exigirChave);
app.use('/api/fornecedores', fornecedoresRouter);
app.use('/api', ordersRouter);

// Interface web (arquivos estáticos). A política de segurança de conteúdo só permite recursos da própria origem.
app.use(express.static(pastaWeb, {
  index: 'index.html',
  setHeaders(res) {
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cache-Control', 'no-cache');
  }
}));

// Rota inexistente
app.use((req, res) => {
  return res.status(404).json({
    status: 'error',
    message: 'Rota não encontrada'
  });
});

// Tratamento global de erros (Express 5 também encaminha erros de handlers async)
app.use(tratarErros);

export default app;
