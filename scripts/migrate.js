const args = process.argv.slice(2);
const comando = args.find((a) => !a.startsWith('--')) ?? 'up';
// O flag --test precisa valer antes de carregar a configuração do banco.
if (args.includes('--test')) process.env.NODE_ENV = 'test';

const { pool } = await import('../src/config/database.js');
const { migrar, statusMigracoes, resetarBancoDeTeste } = await import('../src/db/migrate.js');

try {
  const { rows } = await pool.query('SELECT current_database() AS banco');
  console.log(`Banco: ${rows[0].banco}`);

  if (comando === 'up') {
    const r = await migrar(pool, { log: (m) => console.log(m) });
    console.log(r.aplicadas.length === 0 ? 'Nada a aplicar: o banco já está atualizado.' : `${r.aplicadas.length} migration(s) aplicada(s).`);
  } else if (comando === 'status') {
    for (const m of await statusMigracoes(pool)) {
      console.log(`${m.aplicada ? 'aplicada ' : 'pendente '} ${m.nome}${m.alterada ? '  (ALTERADA depois de aplicada!)' : ''}`);
    }
  } else if (comando === 'reset') {
    if (!args.includes('--test')) throw new Error('O reset exige o flag --test e só roda em banco de teste.');
    await resetarBancoDeTeste(pool);
    console.log('Banco de teste zerado.');
  } else {
    throw new Error(`Comando desconhecido: ${comando}. Use up, status ou reset.`);
  }
} catch (erro) {
  console.error(erro.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
