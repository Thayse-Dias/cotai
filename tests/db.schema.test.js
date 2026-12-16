import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { pool, prepararBanco, limparBanco, criarFornecedor, criarPedido, encerrarBanco } from './helpers/db.js';

beforeAll(prepararBanco);
beforeEach(limparBanco);
afterAll(encerrarBanco);

const q = (sql, params) => pool.query(sql, params);
const codigo = (c) => expect.objectContaining({ code: c });
const CHECK = '23514';
const UNICO = '23505';
const FK = '23503';

async function criarItem(pedidoId, posicao = 1, chave = 'cimento', extra = {}) {
  const informada = extra.informada ?? true;
  const { rows } = await q(
    `INSERT INTO pedido_itens (pedido_id, posicao, chave, descricao, quantidade_informada, quantidade) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
    [pedidoId, posicao, chave, `Item ${chave}`, informada, informada ? extra.quantidade ?? 5 : null]
  );
  return rows[0];
}
async function criarEnvio(pedidoId, fornecedorId) {
  const { rows } = await q(`INSERT INTO envios (pedido_id, fornecedor_id, mensagem) VALUES ($1,$2,'Olá! Preciso de orçamento.') RETURNING *`, [pedidoId, fornecedorId]);
  return rows[0];
}
async function criarProposta(envioId, formato = 'pdf_sistema') {
  const { rows } = await q(`INSERT INTO propostas (envio_id, formato) VALUES ($1,$2) RETURNING *`, [envioId, formato]);
  return rows[0];
}
async function cenarioProposta() {
  const fornecedor = await criarFornecedor('F01');
  const pedido = await criarPedido({ aprovado: true });
  const envio = await criarEnvio(pedido.id, fornecedor.id);
  const proposta = await criarProposta(envio.id);
  return { fornecedor, pedido, envio, proposta };
}

describe('fornecedores', () => {
  it('aplica os valores padrão e começa como pendente', async () => {
    const f = await criarFornecedor('F01');
    expect(f).toMatchObject({ cidade: 'Maceió', uf: 'AL', status_geral: 'pendente', verificacao_existencia: 'pendente' });
  });

  it('rejeita CEP, CNPJ, categoria e código fora do padrão', async () => {
    const base = (campo, valor) => q(`INSERT INTO fornecedores (codigo, nome, categoria, ${campo}) VALUES ('F09','X','bombas',$1)`, [valor]);
    await expect(base('cep', '57040600')).rejects.toMatchObject({ code: CHECK });
    await expect(base('cnpj', '1234')).rejects.toMatchObject({ code: CHECK });
    await expect(base('cnpj', '04.112.582/0001-59')).rejects.toMatchObject({ code: CHECK }); // só dígitos
    await expect(q(`INSERT INTO fornecedores (codigo, nome, categoria) VALUES ('F10','X','padaria')`)).rejects.toMatchObject({ code: CHECK });
    await expect(q(`INSERT INTO fornecedores (codigo, nome, categoria) VALUES ('X1','X','bombas')`)).rejects.toMatchObject({ code: CHECK });
  });

  it('não aceita código nem CNPJ repetidos', async () => {
    await criarFornecedor('F01');
    await expect(criarFornecedor('F01')).rejects.toMatchObject({ code: UNICO });
    await q(`INSERT INTO fornecedores (codigo, nome, categoria, cnpj) VALUES ('F02','A','bombas','04112582000159')`);
    await expect(q(`INSERT INTO fornecedores (codigo, nome, categoria, cnpj) VALUES ('F03','B','bombas','04112582000159')`)).rejects.toMatchObject({ code: UNICO });
  });

  it.each([
    ['pendente', 'pendente', 'pendente', 'pendente'],
    ['ok', 'pendente', 'pendente', 'em_verificacao'],
    ['pendente', 'ok', 'pendente', 'em_verificacao'],
    ['pendente', 'pendente', 'confirmada', 'em_verificacao'],
    ['ok', 'ok', 'pendente', 'em_verificacao'],
    ['ok', 'ok', 'confirmada', 'verificado'],
    ['ok', 'ok', 'nao_confirmada', 'em_verificacao'],
    ['pendente', 'sem_resposta', 'pendente', 'sem_resposta'],
    ['pendente', 'numero_invalido', 'confirmada', 'sem_resposta'],
    ['ok', 'sem_resposta', 'confirmada', 'sem_resposta'],
    ['falhou', 'ok', 'confirmada', 'inativo']
  ])('calcula o status geral: existência %s, contato %s, capacidade %s => %s', async (e, c, k, esperado) => {
    const { rows } = await q(
      `INSERT INTO fornecedores (codigo, nome, categoria, verificacao_existencia, verificacao_contato, verificacao_capacidade)
       VALUES ('F01','X','bombas',$1,$2,$3) RETURNING status_geral`, [e, c, k]);
    expect(rows[0].status_geral).toBe(esperado);
  });

  it('não deixa gravar o status geral diretamente', async () => {
    await criarFornecedor('F01');
    await expect(q(`UPDATE fornecedores SET status_geral = 'verificado'`)).rejects.toThrow(/status_geral/);
  });

  it('atualiza updated_at a cada alteração', async () => {
    const f = await criarFornecedor('F01');
    await new Promise((r) => setTimeout(r, 15));
    const { rows } = await q(`UPDATE fornecedores SET nome = 'Novo nome' WHERE id = $1 RETURNING created_at, updated_at`, [f.id]);
    expect(rows[0].updated_at.getTime()).toBeGreaterThan(rows[0].created_at.getTime());
  });
});

describe('pedidos, itens e perguntas', () => {
  it('exige quem aprovou e quando para os status aprovados', async () => {
    await expect(q(`INSERT INTO pedidos (texto_original, status) VALUES ('x', 'aprovado')`)).rejects.toMatchObject({ code: CHECK });
    await expect(q(`INSERT INTO pedidos (texto_original, status, aprovado_por) VALUES ('x', 'enviado', 'thays')`)).rejects.toMatchObject({ code: CHECK });
    const p = await criarPedido({ aprovado: true });
    expect(p.status).toBe('aprovado');
  });

  it('rejeita status inexistente e texto vazio', async () => {
    await expect(q(`INSERT INTO pedidos (texto_original, status) VALUES ('x', 'pago')`)).rejects.toMatchObject({ code: CHECK });
    await expect(q(`INSERT INTO pedidos (texto_original) VALUES ('   ')`)).rejects.toMatchObject({ code: CHECK });
  });

  it('nunca assume quantidade: não informada fica nula', async () => {
    const p = await criarPedido();
    const ok = await criarItem(p.id, 1, 'tubo', { informada: false });
    expect(ok.quantidade).toBeNull();
    await expect(q(`INSERT INTO pedido_itens (pedido_id, posicao, chave, descricao, quantidade_informada, quantidade) VALUES ($1,2,'a','A',false,1)`, [p.id])).rejects.toMatchObject({ code: CHECK });
    await expect(q(`INSERT INTO pedido_itens (pedido_id, posicao, chave, descricao, quantidade_informada, quantidade) VALUES ($1,3,'b','B',true,NULL)`, [p.id])).rejects.toMatchObject({ code: CHECK });
    await expect(q(`INSERT INTO pedido_itens (pedido_id, posicao, chave, descricao, quantidade_informada, quantidade) VALUES ($1,4,'c','C',true,0)`, [p.id])).rejects.toMatchObject({ code: CHECK });
  });

  it('não repete posição nem chave no mesmo pedido', async () => {
    const p = await criarPedido();
    await criarItem(p.id, 1, 'cimento');
    await expect(criarItem(p.id, 1, 'tijolo')).rejects.toMatchObject({ code: UNICO });
    await expect(criarItem(p.id, 2, 'cimento')).rejects.toMatchObject({ code: UNICO });
  });

  it('não aceita pergunta ligada a item de outro pedido', async () => {
    const p1 = await criarPedido();
    const p2 = await criarPedido();
    const itemDoP1 = await criarItem(p1.id);
    await expect(q(`INSERT INTO pedido_perguntas (pedido_id, pedido_item_id, topico, texto) VALUES ($1,$2,'marca','Qual marca?')`, [p2.id, itemDoP1.id])).rejects.toMatchObject({ code: FK });
    await q(`INSERT INTO pedido_perguntas (pedido_id, pedido_item_id, topico, texto) VALUES ($1,$2,'marca','Qual marca?')`, [p1.id, itemDoP1.id]);
  });

  it('exige resposta e data juntas', async () => {
    const p = await criarPedido();
    await expect(q(`INSERT INTO pedido_perguntas (pedido_id, topico, texto, resposta) VALUES ($1,'marca','Qual?','Ciser')`, [p.id])).rejects.toMatchObject({ code: CHECK });
    await q(`INSERT INTO pedido_perguntas (pedido_id, topico, texto, resposta, respondida_em) VALUES ($1,'marca','Qual?','Ciser', now())`, [p.id]);
  });

  it('apagar o pedido apaga itens e perguntas', async () => {
    const p = await criarPedido();
    const item = await criarItem(p.id);
    await q(`INSERT INTO pedido_perguntas (pedido_id, pedido_item_id, topico, texto) VALUES ($1,$2,'marca','Qual?')`, [p.id, item.id]);
    await q('DELETE FROM pedidos WHERE id = $1', [p.id]);
    expect((await q('SELECT count(*)::int AS n FROM pedido_itens')).rows[0].n).toBe(0);
    expect((await q('SELECT count(*)::int AS n FROM pedido_perguntas')).rows[0].n).toBe(0);
  });
});

describe('envios', () => {
  it('só permite enviar pedido já aprovado por uma pessoa', async () => {
    const f = await criarFornecedor('F01');
    const naoAprovado = await criarPedido();
    await expect(criarEnvio(naoAprovado.id, f.id)).rejects.toThrow(/ainda não foi aprovado/);
    const aprovado = await criarPedido({ aprovado: true });
    const envio = await criarEnvio(aprovado.id, f.id);
    expect(envio.status).toBe('preparado');
  });

  it('não repete o envio para o mesmo fornecedor no mesmo pedido', async () => {
    const f = await criarFornecedor('F01');
    const p = await criarPedido({ aprovado: true });
    await criarEnvio(p.id, f.id);
    await expect(criarEnvio(p.id, f.id)).rejects.toMatchObject({ code: UNICO });
  });

  it('mantém as datas coerentes', async () => {
    const f = await criarFornecedor('F01');
    const p = await criarPedido({ aprovado: true });
    const e = await criarEnvio(p.id, f.id);
    await expect(q(`UPDATE envios SET status = 'enviado' WHERE id = $1`, [e.id])).rejects.toMatchObject({ code: CHECK });
    await expect(q(`UPDATE envios SET status='respondido', enviado_em = now(), respondido_em = now() - interval '1 hour' WHERE id = $1`, [e.id])).rejects.toMatchObject({ code: CHECK });
    await q(`UPDATE envios SET status='respondido', enviado_em = now() - interval '2 hours', respondido_em = now() WHERE id = $1`, [e.id]);
  });

  it('não apaga fornecedor que já tem envio', async () => {
    const f = await criarFornecedor('F01');
    const p = await criarPedido({ aprovado: true });
    await criarEnvio(p.id, f.id);
    await expect(q('DELETE FROM fornecedores WHERE id = $1', [f.id])).rejects.toMatchObject({ code: FK });
  });
});

describe('propostas', () => {
  it('rejeita formato inválido, validade antes da emissão, valores negativos e desconto acima de 100%', async () => {
    const { envio } = await cenarioProposta();
    await expect(criarProposta(envio.id, 'carta')).rejects.toMatchObject({ code: CHECK });
    await expect(q(`INSERT INTO propostas (envio_id, versao, formato, emissao, validade) VALUES ($1,2,'foto','2026-11-18','2026-11-10')`, [envio.id])).rejects.toMatchObject({ code: CHECK });
    await expect(q(`INSERT INTO propostas (envio_id, versao, formato, frete) VALUES ($1,3,'foto',-5)`, [envio.id])).rejects.toMatchObject({ code: CHECK });
    await expect(q(`INSERT INTO propostas (envio_id, versao, formato, desconto_a_vista_percentual) VALUES ($1,4,'foto',120)`, [envio.id])).rejects.toMatchObject({ code: CHECK });
  });

  it('guarda o orçamento nº 328918 da Bento (valores do documento)', async () => {
    const { envio, proposta } = await cenarioProposta();
    await q(`UPDATE propostas SET numero_documento='0000328918', emissao='2026-11-18', validade='2026-11-27', total_a_prazo=107.40, preco_a_vista_total=102.00, frete=0, prazo_entrega_dias=NULL WHERE id=$1`, [proposta.id]);
    await q(`INSERT INTO proposta_itens (proposta_id, descricao_original, quantidade, unidade_do_preco, preco_unitario, total_escrito, origem_unidade, ambiguidade)
             VALUES ($1,'TRELICA CONCRETADA',2.4,'m',16,38.40,'observacao','Quantidade 2,4 sem unidade na tabela; a observação cita 2 barras de 1,20 m.')`, [proposta.id]);
    const { rows } = await q('SELECT total_a_prazo, preco_a_vista_total, prazo_entrega_dias FROM propostas WHERE envio_id = $1', [envio.id]);
    expect(rows[0]).toMatchObject({ total_a_prazo: '107.40', preco_a_vista_total: '102.00', prazo_entrega_dias: null });
  });

  it('valida itens da proposta e a versão', async () => {
    const { envio, proposta } = await cenarioProposta();
    await expect(q(`INSERT INTO proposta_itens (proposta_id, descricao_original, preco_unitario, fator_para_base) VALUES ($1,'x',1,0)`, [proposta.id])).rejects.toMatchObject({ code: CHECK });
    await expect(q(`INSERT INTO proposta_itens (proposta_id, descricao_original, preco_unitario) VALUES ($1,'x',-1)`, [proposta.id])).rejects.toMatchObject({ code: CHECK });
    await expect(q(`INSERT INTO propostas (envio_id, versao, formato) VALUES ($1,1,'foto')`, [envio.id])).rejects.toMatchObject({ code: UNICO });
  });

  it('exige quem resolveu a ambiguidade e como, e a prende à própria proposta', async () => {
    const { envio, proposta } = await cenarioProposta();
    await expect(q(`INSERT INTO proposta_ambiguidades (proposta_id, descricao, resolvida) VALUES ($1,'Unidade da treliça',true)`, [proposta.id])).rejects.toMatchObject({ code: CHECK });
    const outro = await q(`INSERT INTO propostas (envio_id, versao, formato) VALUES ($1,2,'foto') RETURNING id`, [envio.id]);
    const item = await q(`INSERT INTO proposta_itens (proposta_id, descricao_original, preco_unitario) VALUES ($1,'x',1) RETURNING id`, [outro.rows[0].id]);
    await expect(q(`INSERT INTO proposta_ambiguidades (proposta_id, proposta_item_id, descricao) VALUES ($1,$2,'?')`, [proposta.id, item.rows[0].id])).rejects.toMatchObject({ code: FK });
  });
});

describe('aprovações', () => {
  it('recusa aprovar proposta com ambiguidade pendente e aceita depois de resolvida', async () => {
    const { pedido, proposta } = await cenarioProposta();
    const amb = await q(`INSERT INTO proposta_ambiguidades (proposta_id, descricao) VALUES ($1,'Unidade da treliça') RETURNING id`, [proposta.id]);
    await expect(q(`INSERT INTO aprovacoes (pedido_id, proposta_id, aprovado_por) VALUES ($1,$2,'thays')`, [pedido.id, proposta.id])).rejects.toThrow(/ambiguidade\(s\) sem resolver/);
    await q(`UPDATE proposta_ambiguidades SET resolvida = true, resolucao = 'Confirmado com a loja: metros', resolvida_por = 'thays', resolvida_em = now() WHERE id = $1`, [amb.rows[0].id]);
    await q(`INSERT INTO aprovacoes (pedido_id, proposta_id, aprovado_por) VALUES ($1,$2,'thays')`, [pedido.id, proposta.id]);
  });

  it('recusa proposta que não pertence ao pedido e segunda aprovação do mesmo pedido', async () => {
    const { pedido, proposta } = await cenarioProposta();
    const outroPedido = await criarPedido({ aprovado: true });
    await expect(q(`INSERT INTO aprovacoes (pedido_id, proposta_id, aprovado_por) VALUES ($1,$2,'thays')`, [outroPedido.id, proposta.id])).rejects.toThrow(/não pertence ao pedido/);
    await q(`INSERT INTO aprovacoes (pedido_id, proposta_id, aprovado_por) VALUES ($1,$2,'thays')`, [pedido.id, proposta.id]);
    await expect(q(`INSERT INTO aprovacoes (pedido_id, proposta_id, aprovado_por) VALUES ($1,$2,'outra pessoa')`, [pedido.id, proposta.id])).rejects.toMatchObject({ code: UNICO });
  });

  it('exige o nome de quem aprovou', async () => {
    const { pedido, proposta } = await cenarioProposta();
    await expect(q(`INSERT INTO aprovacoes (pedido_id, proposta_id, aprovado_por) VALUES ($1,$2,'  ')`, [pedido.id, proposta.id])).rejects.toMatchObject({ code: CHECK });
  });
});

describe('registro de auditoria', () => {
  it('aceita inclusão, mas não alteração nem exclusão', async () => {
    await q(`INSERT INTO audit_log (ator, acao, entidade, entidade_id, detalhes) VALUES ('thays','pedido_aprovado','pedido','1','{"origem":"teste"}')`);
    await expect(q(`UPDATE audit_log SET ator = 'outra pessoa'`)).rejects.toThrow(/somente de inclusão/);
    await expect(q(`DELETE FROM audit_log`)).rejects.toThrow(/somente de inclusão/);
    expect((await q('SELECT count(*)::int AS n FROM audit_log')).rows[0].n).toBe(1);
  });

  it('exige detalhes em formato de objeto', async () => {
    await expect(q(`INSERT INTO audit_log (ator, acao, entidade, detalhes) VALUES ('thays','x','pedido','[1,2]')`)).rejects.toMatchObject({ code: CHECK });
  });
});
