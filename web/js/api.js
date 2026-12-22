// Acesso à API. A chave fica só na memória desta página: nunca no código, nunca no armazenamento do navegador.

export class ErroApi extends Error {
  constructor(status, mensagem, { codigo, detalhes } = {}) {
    super(mensagem);
    this.name = 'ErroApi';
    this.status = status;
    this.codigo = codigo;
    this.detalhes = detalhes;
  }
}

export function criarApi({ fetchFn = (...args) => globalThis.fetch(...args) } = {}) {
  let chave = '';

  async function chamar(metodo, caminho, corpo) {
    const headers = {};
    if (corpo !== undefined) headers['Content-Type'] = 'application/json';
    if (chave) headers['X-API-Key'] = chave;

    let resposta;
    try {
      resposta = await fetchFn(caminho, { method: metodo, headers, body: corpo === undefined ? undefined : JSON.stringify(corpo) });
    } catch {
      throw new ErroApi(0, 'Não foi possível falar com o servidor. Verifique se a API está no ar.', { codigo: 'rede' });
    }

    const texto = await resposta.text();
    let json = null;
    try {
      json = texto ? JSON.parse(texto) : null;
    } catch {
      json = null;
    }
    if (!resposta.ok) {
      throw new ErroApi(resposta.status, json?.message ?? `Erro ${resposta.status} do servidor.`, { codigo: json?.codigo, detalhes: json?.detalhes });
    }
    return json;
  }

  return {
    definirChave(valor) { chave = valor ?? ''; },
    temChave() { return chave !== ''; },
    chamar
  };
}
