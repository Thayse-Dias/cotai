// Erros de negócio com status HTTP. O manipulador de erros do app transforma isto em JSON.
export class HttpError extends Error {
  constructor(status, message, { codigo, detalhes } = {}) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.codigo = codigo;
    this.detalhes = detalhes;
  }
}

export const invalido = (mensagem, detalhes) => new HttpError(400, mensagem, { codigo: 'requisicao_invalida', detalhes });
export const naoEncontrado = (mensagem) => new HttpError(404, mensagem, { codigo: 'nao_encontrado' });
export const conflito = (mensagem, detalhes) => new HttpError(409, mensagem, { codigo: 'conflito', detalhes });
export const indisponivel = (mensagem) => new HttpError(503, mensagem, { codigo: 'indisponivel' });
