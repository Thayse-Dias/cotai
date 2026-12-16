import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const DIRETORIO_PADRAO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'migrations');
const CHAVE_DO_BLOQUEIO = 726150; // impede duas execuções simultâneas das migrations

const checksum = (texto) => crypto.createHash('sha256').update(texto).digest('hex');

function validarNomeDaTabela(nome) {
  if (!/^[a-z_][a-z0-9_]*$/.test(nome)) throw new Error(`Nome de tabela de controle inválido: ${nome}`);
  return nome;
}

export async function listarArquivos(dir = DIRETORIO_PADRAO) {
  const nomes = (await fs.readdir(dir)).filter((n) => /^\d+_.+\.sql$/.test(n)).sort();
  const arquivos = [];
  for (const nome of nomes) {
    const sql = await fs.readFile(path.join(dir, nome), 'utf-8');
    arquivos.push({ nome, sql, checksum: checksum(sql) });
  }
  return arquivos;
}

async function garantirTabelaDeControle(client, tabela) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS ${tabela} (
      nome TEXT PRIMARY KEY,
      checksum TEXT NOT NULL,
      aplicada_em TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);
}

// Aplica, em ordem, as migrations ainda não aplicadas. Cada uma roda em uma transação.
// Uma migration já aplicada nunca pode ser editada: o checksum acusa a alteração.
export async function migrar(pool, { dir = DIRETORIO_PADRAO, tabela = 'schema_migrations', log = () => {} } = {}) {
  const controle = validarNomeDaTabela(tabela);
  const arquivos = await listarArquivos(dir);
  const client = await pool.connect();
  const aplicadasAgora = [];
  try {
    await client.query('SELECT pg_advisory_lock($1)', [CHAVE_DO_BLOQUEIO]);
    await garantirTabelaDeControle(client, controle);
    const { rows } = await client.query(`SELECT nome, checksum FROM ${controle}`);
    const jaAplicadas = new Map(rows.map((r) => [r.nome, r.checksum]));

    for (const arq of arquivos) {
      if (jaAplicadas.has(arq.nome)) {
        if (jaAplicadas.get(arq.nome) !== arq.checksum) {
          throw new Error(
            `A migration ${arq.nome} já foi aplicada e depois foi alterada. Não edite migrations antigas: crie uma nova.`
          );
        }
        continue;
      }
      try {
        await client.query('BEGIN');
        await client.query(arq.sql);
        await client.query(`INSERT INTO ${controle} (nome, checksum) VALUES ($1, $2)`, [arq.nome, arq.checksum]);
        await client.query('COMMIT');
      } catch (erro) {
        await client.query('ROLLBACK');
        throw new Error(`Falha na migration ${arq.nome}: ${erro.message}`);
      }
      aplicadasAgora.push(arq.nome);
      log(`aplicada: ${arq.nome}`);
    }
    return { aplicadas: aplicadasAgora, total: arquivos.length };
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [CHAVE_DO_BLOQUEIO]).catch(() => {});
    client.release();
  }
}

export async function statusMigracoes(pool, { dir = DIRETORIO_PADRAO, tabela = 'schema_migrations' } = {}) {
  const controle = validarNomeDaTabela(tabela);
  const arquivos = await listarArquivos(dir);
  const existe = await pool.query('SELECT to_regclass($1) AS t', [controle]);
  const aplicadas = new Map();
  if (existe.rows[0].t) {
    const { rows } = await pool.query(`SELECT nome, checksum, aplicada_em FROM ${controle}`);
    rows.forEach((r) => aplicadas.set(r.nome, r));
  }
  return arquivos.map((a) => {
    const ap = aplicadas.get(a.nome);
    return { nome: a.nome, aplicada: Boolean(ap), aplicadaEm: ap?.aplicada_em ?? null, alterada: Boolean(ap) && ap.checksum !== a.checksum };
  });
}

// Só para bancos de teste: apaga tudo e recria o schema public.
export async function resetarBancoDeTeste(pool) {
  const { rows } = await pool.query('SELECT current_database() AS banco');
  const banco = rows[0].banco;
  if (!banco.endsWith('_test')) {
    throw new Error(`Recusado: o reset só roda em banco de teste (nome terminado em _test). Banco atual: ${banco}.`);
  }
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  return banco;
}
