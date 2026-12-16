// Utilidades de CNPJ. Validar os dígitos mostra que o número está bem formado,
// mas NÃO prova que a empresa existe: isso exige consulta a fonte oficial.

export function normalizarCnpj(valor) {
  if (valor === null || valor === undefined || String(valor).trim() === '') return null;
  return String(valor).replace(/\D/g, '');
}

function digitoVerificador(base) {
  const pesos = base.length === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const resto = base.split('').reduce((soma, d, i) => soma + Number(d) * pesos[i], 0) % 11;
  return resto < 2 ? '0' : String(11 - resto);
}

export function cnpjValido(valor) {
  const d = normalizarCnpj(valor);
  if (!d || d.length !== 14 || /^(\d)\1{13}$/.test(d)) return false;
  const d1 = digitoVerificador(d.slice(0, 12));
  const d2 = digitoVerificador(d.slice(0, 12) + d1);
  return d.slice(12) === d1 + d2;
}

export function formatarCnpj(valor) {
  const d = normalizarCnpj(valor);
  if (!d || d.length !== 14) return null;
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
}
