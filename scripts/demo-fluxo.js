// Demonstração do fluxo completo. Roda SEMPRE no banco de teste, com dados fictícios.
//   npm run demo                      mostra tudo de uma vez
//   npm run demo -- --passo-a-passo   espera Enter entre as etapas (bom para apresentar)
process.env.NODE_ENV = 'test'; // precisa valer antes de carregar a configuração do banco

import readline from 'node:readline/promises';

const passoAPasso = process.argv.includes('--passo-a-passo');
const { default: app } = await import('../src/app.js');
const { pool } = await import('../src/config/database.js');
const { migrar } = await import('../src/db/migrate.js');
const { executarDemo } = await import('./demo/fluxo.js');

const rl = passoAPasso ? readline.createInterface({ input: process.stdin, output: process.stdout }) : null;

try {
  await migrar(pool);
  await executarDemo({
    app,
    pool,
    pausar: async () => { if (rl) await rl.question('\n[Enter para continuar] '); }
  });
} catch (erro) {
  console.error(`\nA demonstração falhou: ${erro.message}`);
  process.exitCode = 1;
} finally {
  rl?.close();
  await pool.end();
}
