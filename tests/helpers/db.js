import { vi } from 'vitest';
import { pool } from '../../src/config/database.js';
import { migrar } from '../../src/db/migrate.js';

export const TABELAS = [
  'audit_log', 'aprovacoes', 'proposta_ambiguidades', 'proposta_itens', 'propostas',
  'envios', 'pedido_perguntas', 'pedido_itens', 'pedidos', 'fornecedores'
];

// Máquinas mais lentas precisam de mais tempo, e cada arquivo pode esperar a vez de usar o banco.
vi.setConfig({ testTimeout: 30000, hookTimeout: 180000 });

// Chave do bloqueio entre arquivos de teste (diferente da chave do executor de migrations).
const CHAVE_DOS_TESTES_DE_BANCO = 726151;
let bancoVerificado = false;
let conexaoDaVez = null;

// Trava de segurança: estes testes apagam tabelas inteiras e só podem rodar em banco de teste.
async function exigirBancoDeTeste() {
  if (bancoVerificado) return;
  const { rows } = await pool.query('SELECT current_database() AS banco');
  if (!rows[0].banco.endsWith('_test')) {
    throw new Error(`Recusado: os testes de banco só rodam em banco de teste (nome terminado em _test). Banco atual: ${rows[0].banco}.`);
  }
  bancoVerificado = true;
}

// Todos os arquivos de teste de banco compartilham o mesmo banco. Cada um espera a sua vez com um
// bloqueio do PostgreSQL, então eles não se atrapalham mesmo que o Vitest os rode em paralelo.
// Se o processo cair, o PostgreSQL solta o bloqueio sozinho.
export async function prepararBanco() {
  await exigirBancoDeTeste();
  conexaoDaVez = await pool.connect();
  await conexaoDaVez.query('SELECT pg_advisory_lock($1)', [CHAVE_DOS_TESTES_DE_BANCO]);
  await migrar(pool);
}

export async function encerrarBanco() {
  if (conexaoDaVez) {
    try {
      await conexaoDaVez.query('SELECT pg_advisory_unlock($1)', [CHAVE_DOS_TESTES_DE_BANCO]);
    } finally {
      conexaoDaVez.release();
      conexaoDaVez = null;
    }
  }
  await pool.end();
}

export async function limparBanco() {
  await exigirBancoDeTeste();
  await pool.query(`TRUNCATE ${TABELAS.join(', ')} RESTART IDENTITY CASCADE`);
}

export async function criarFornecedor(codigo = 'F01', extra = {}) {
  const { rows } = await pool.query(
    `INSERT INTO fornecedores (codigo, nome, categoria) VALUES ($1, $2, $3) RETURNING *`,
    [codigo, extra.nome ?? `Fornecedor ${codigo}`, extra.categoria ?? 'construcao_geral']
  );
  return rows[0];
}

export async function criarPedido({ aprovado = false } = {}) {
  const { rows } = aprovado
    ? await pool.query(`INSERT INTO pedidos (texto_original, status, aprovado_por, aprovado_em) VALUES ('5 sacos de cimento', 'aprovado', 'thays', now()) RETURNING *`)
    : await pool.query(`INSERT INTO pedidos (texto_original) VALUES ('5 sacos de cimento') RETURNING *`);
  return rows[0];
}

export { pool };
