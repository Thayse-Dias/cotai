import { HttpError } from './errors.js';

// Transforma qualquer erro em uma resposta JSON segura: sem stack, sem nomes de tabela ou de constraint.
export function tratarErros(err, req, res, next) {
  // Erros de negócio com mensagem própria
  if (err instanceof HttpError) {
    const corpo = { status: 'error', codigo: err.codigo, message: err.message };
    if (err.detalhes) corpo.detalhes = err.detalhes;
    return res.status(err.status).json(corpo);
  }

  // Erros do PostgreSQL: 23xxx são regras de integridade; 22xxx são valores fora do formato.
  if (typeof err?.code === 'string' && /^\d{2}[0-9A-Z]{3}$/.test(err.code)) {
    if (err.code.startsWith('23')) {
      // Regras que escrevemos nos gatilhos (sem nome de constraint) têm mensagem segura para mostrar.
      const mensagem = err.constraint ? 'A operação viola uma regra de integridade dos dados.' : err.message;
      return res.status(409).json({ status: 'error', codigo: 'integridade', message: mensagem });
    }
    if (err.code.startsWith('22')) {
      return res.status(400).json({ status: 'error', codigo: 'valor_invalido', message: 'Algum valor está fora do formato ou do limite aceito.' });
    }
  }

  const status = err.status ?? err.statusCode ?? 500;

  if (status >= 500) {
    console.error('Erro não tratado:', err);
  }

  return res.status(status).json({
    status: 'error',
    message: status >= 500 ? 'Erro interno do servidor' : 'Requisição inválida'
  });
}
