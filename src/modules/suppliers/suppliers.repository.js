import { normalizarCnpj, cnpjValido } from './cnpj.js';

export const VALORES = {
  existencia: ['pendente', 'ok', 'falhou'],
  contato: ['pendente', 'ok', 'sem_resposta', 'numero_invalido'],
  capacidade: ['pendente', 'confirmada', 'nao_confirmada']
};

const COLUNAS = `id, codigo, nome, categoria, logradouro, bairro, cidade, uf, cep, telefone, tipo_telefone,
  canal_cotacao, contato_comercial, site, cnpj, produtos_atendidos, fonte, data_cadastro,
  verificacao_existencia, verificacao_contato, verificacao_capacidade, status_geral,
  ultima_verificacao, responsavel, alertas`;

// Carga inicial idempotente: quem já existe (pelo código) não é alterado,
// para nunca sobrescrever o estado de verificação.
export async function semearFornecedores(pool, fornecedores) {
  const inseridos = [];
  const jaExistiam = [];
  for (const f of fornecedores) {
    const cnpj = normalizarCnpj(f.cnpj);
    if (cnpj && !cnpjValido(cnpj)) throw new Error(`CNPJ inválido para ${f.codigo}: ${f.cnpj}`);
    const { rowCount } = await pool.query(
      `INSERT INTO fornecedores (codigo, nome, categoria, logradouro, bairro, cidade, uf, cep, telefone, tipo_telefone,
          cnpj, produtos_atendidos, fonte, verificacao_existencia, verificacao_contato, verificacao_capacidade, alertas)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
       ON CONFLICT (codigo) DO NOTHING`,
      [f.codigo, f.nome, f.categoria, f.logradouro ?? null, f.bairro ?? null, f.cidade ?? 'Maceió', f.uf ?? 'AL', f.cep ?? null,
        f.telefone ?? null, f.tipoTelefone ?? null, cnpj, f.produtosAtendidos ?? null, f.fonte ?? null,
        f.verificacaoExistencia ?? 'pendente', f.verificacaoContato ?? 'pendente', f.verificacaoCapacidade ?? 'pendente', f.alertas ?? null]
    );
    (rowCount === 1 ? inseridos : jaExistiam).push(f.codigo);
  }
  return { inseridos, jaExistiam };
}

export async function listarFornecedores(pool, { categoria, status } = {}) {
  const filtros = [];
  const valores = [];
  if (categoria) { valores.push(categoria); filtros.push(`categoria = $${valores.length}`); }
  if (status) { valores.push(status); filtros.push(`status_geral = $${valores.length}`); }
  const where = filtros.length ? `WHERE ${filtros.join(' AND ')}` : '';
  const { rows } = await pool.query(`SELECT ${COLUNAS} FROM fornecedores ${where} ORDER BY codigo`, valores);
  return rows;
}

export async function buscarFornecedor(pool, codigo) {
  const { rows } = await pool.query(`SELECT ${COLUNAS} FROM fornecedores WHERE codigo = $1`, [codigo]);
  return rows[0] ?? null;
}

// Atualiza as verificações e grava a ação no registro de auditoria, na mesma transação.
export async function atualizarVerificacao(pool, codigo, { existencia, contato, capacidade, responsavel }) {
  if (!responsavel || !String(responsavel).trim()) throw new Error('Informe quem fez a verificação (responsavel).');
  const checar = (nome, valor, permitidos) => {
    if (valor !== undefined && !permitidos.includes(valor)) {
      throw new Error(`Valor inválido para ${nome}: “${valor}”. Use: ${permitidos.join(', ')}.`);
    }
  };
  checar('existencia', existencia, VALORES.existencia);
  checar('contato', contato, VALORES.contato);
  checar('capacidade', capacidade, VALORES.capacidade);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const antes = await client.query(
      'SELECT verificacao_existencia, verificacao_contato, verificacao_capacidade, status_geral FROM fornecedores WHERE codigo = $1 FOR UPDATE',
      [codigo]
    );
    if (antes.rowCount === 0) throw new Error(`Fornecedor ${codigo} não encontrado.`);
    const { rows } = await client.query(
      `UPDATE fornecedores SET
         verificacao_existencia = COALESCE($2, verificacao_existencia),
         verificacao_contato = COALESCE($3, verificacao_contato),
         verificacao_capacidade = COALESCE($4, verificacao_capacidade),
         ultima_verificacao = CURRENT_DATE, responsavel = $5
       WHERE codigo = $1 RETURNING ${COLUNAS}`,
      [codigo, existencia ?? null, contato ?? null, capacidade ?? null, responsavel]
    );
    await client.query(
      `INSERT INTO audit_log (ator, acao, entidade, entidade_id, detalhes) VALUES ($1, 'verificacao_atualizada', 'fornecedor', $2, $3)`,
      [responsavel, codigo, JSON.stringify({ antes: antes.rows[0], depois: { existencia, contato, capacidade }, statusDepois: rows[0].status_geral })]
    );
    await client.query('COMMIT');
    return rows[0];
  } catch (erro) {
    await client.query('ROLLBACK');
    throw erro;
  } finally {
    client.release();
  }
}
