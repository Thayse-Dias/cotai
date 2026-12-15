// Erros que não adianta repetir caso a caso: chave inválida ou conta sem crédito.
export function ehErroFatal(erro) {
  const msg = String(erro?.message ?? '');
  return erro?.status === 401 || erro?.status === 403 || /credit balance|invalid x-api-key|authentication/i.test(msg);
}
