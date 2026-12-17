import crypto from 'node:crypto';

// Proteção PROVISÓRIA por chave compartilhada, até existir login e usuários de verdade.
// - Se API_KEY estiver definida, toda requisição a /api precisa do cabeçalho X-API-Key igual a ela.
// - Se não estiver definida, só é aceito fora de produção (desenvolvimento e testes).
export function exigirChave(req, res, next) {
  const esperada = process.env.API_KEY;
  if (!esperada) {
    if (process.env.NODE_ENV === 'production') {
      return res.status(503).json({ status: 'error', codigo: 'indisponivel', message: 'API_KEY não configurada no servidor.' });
    }
    return next();
  }
  const recebida = req.get('x-api-key') ?? '';
  const a = crypto.createHash('sha256').update(String(recebida)).digest();
  const b = crypto.createHash('sha256').update(esperada).digest();
  if (!crypto.timingSafeEqual(a, b)) {
    return res.status(401).json({ status: 'error', codigo: 'nao_autorizado', message: 'Chave de API ausente ou inválida.' });
  }
  return next();
}
