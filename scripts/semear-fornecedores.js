import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from '../src/config/database.js';
import { semearFornecedores } from '../src/modules/suppliers/suppliers.repository.js';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

try {
  const dados = JSON.parse(await fs.readFile(path.join(raiz, 'data', 'fornecedores-iniciais.json'), 'utf-8'));
  const r = await semearFornecedores(pool, dados.fornecedores);
  console.log(`Inseridos: ${r.inseridos.length} (${r.inseridos.join(', ') || 'nenhum'})`);
  console.log(`Já existiam: ${r.jaExistiam.length} (não foram alterados)`);
} catch (erro) {
  if (erro.code === '42P01') console.error('A tabela de fornecedores não existe. Rode antes: npm run migrate');
  else console.error(erro.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
