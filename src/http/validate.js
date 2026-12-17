import { invalido } from './errors.js';

// Valida dados com um schema do zod e devolve os dados limpos, ou lança 400 com os campos errados.
export function validar(schema, dados) {
  const r = schema.safeParse(dados ?? {});
  if (!r.success) {
    throw invalido(
      'Dados inválidos.',
      r.error.issues.map((i) => ({ campo: i.path.join('.') || '(raiz)', mensagem: i.message }))
    );
  }
  return r.data;
}

export function idDaRota(valor, nome = 'id') {
  if (!/^[1-9][0-9]{0,14}$/.test(String(valor))) {
    throw invalido(`O ${nome} deve ser um número inteiro positivo.`);
  }
  return Number(valor);
}
