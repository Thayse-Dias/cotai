import { HttpError, naoEncontrado, conflito, invalido } from '../../http/errors.js';
import { montarMensagem } from './orders.message.js';
import { montarPedidoParaComparar, montarPropostasParaComparar } from './orders.compare.js';
import { compararPropostas } from '../comparison/compare.js';

// ---------- utilidades ----------
export async function transacao(pool, fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const r = await fn(client);
    await client.query('COMMIT');
    return r;
  } catch (erro) {
    await client.query('ROLLBACK');
    throw erro;
  } finally {
    client.release();
  }
}

const semAcento = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const slug = (s) => semAcento(s).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'item';
const num = (v) => (v === null || v === undefined ? null : Number(v));
const iso = (d) => (d instanceof Date ? d.toISOString() : d ?? null);

async function auditar(db, ator, acao, entidade, entidadeId, detalhes = {}) {
  await db.query(
    `INSERT INTO audit_log (ator, acao, entidade, entidade_id, detalhes) VALUES ($1, $2, $3, $4, $5)`,
    [ator || 'sistema', acao, entidade, String(entidadeId), JSON.stringify(detalhes)]
  );
}

async function travarPedido(db, id) {
  const { rows } = await db.query('SELECT * FROM pedidos WHERE id = $1 FOR UPDATE', [id]);
  if (rows.length === 0) throw naoEncontrado('Pedido não encontrado.');
  return rows[0];
}

// ---------- pedidos ----------
function itemParaApi(i) {
  return {
    posicao: i.posicao,
    chave: i.chave,
    descricao: i.descricao,
    quantidadeInformada: i.quantidade_informada,
    quantidade: num(i.quantidade),
    unidade: i.unidade,
    especificacoes: i.especificacoes,
    faltando: i.faltando
  };
}

function perguntaParaApi(p) {
  return { id: Number(p.id), topico: p.topico, itemPosicao: p.item_posicao ?? null, texto: p.texto, resposta: p.resposta, respondidaEm: iso(p.respondida_em) };
}

export async function obterPedido(db, id) {
  const { rows } = await db.query(
    `SELECT id, texto_original, status, entrega_local, prazo, avisos, modelo_ia, criado_por, aprovado_por, aprovado_em, created_at
     FROM pedidos WHERE id = $1`, [id]);
  if (rows.length === 0) throw naoEncontrado('Pedido não encontrado.');
  const p = rows[0];
  const itens = await db.query(
    `SELECT id, posicao, chave, descricao, quantidade_informada, quantidade, unidade, especificacoes, faltando
     FROM pedido_itens WHERE pedido_id = $1 ORDER BY posicao`, [id]);
  const perguntas = await db.query(
    `SELECT q.id, q.topico, q.texto, q.resposta, q.respondida_em, i.posicao AS item_posicao
     FROM pedido_perguntas q LEFT JOIN pedido_itens i ON i.id = q.pedido_item_id
     WHERE q.pedido_id = $1 ORDER BY q.id`, [id]);
  return {
    id: Number(p.id),
    status: p.status,
    textoOriginal: p.texto_original,
    entregaLocal: p.entrega_local,
    prazo: p.prazo,
    avisos: p.avisos,
    modeloIa: p.modelo_ia,
    criadoPor: p.criado_por,
    aprovadoPor: p.aprovado_por,
    aprovadoEm: iso(p.aprovado_em),
    criadoEm: iso(p.created_at),
    itens: itens.rows.map(itemParaApi),
    perguntas: perguntas.rows.map(perguntaParaApi)
  };
}

export async function listarPedidos(db, { status, limite = 50 } = {}) {
  const valores = [];
  let where = '';
  if (status) { valores.push(status); where = 'WHERE status = $1'; }
  valores.push(limite);
  const { rows } = await db.query(
    `SELECT id, status, left(texto_original, 120) AS texto, created_at,
            (SELECT count(*)::int FROM pedido_itens i WHERE i.pedido_id = pedidos.id) AS itens
     FROM pedidos ${where} ORDER BY id DESC LIMIT $${valores.length}`, valores);
  return rows.map((r) => ({ id: Number(r.id), status: r.status, texto: r.texto, itens: r.itens, criadoEm: iso(r.created_at) }));
}

export async function criarPedido(pool, { texto, interpretacao, criadoPor, modelo = null }) {
  if (!interpretacao.itens || interpretacao.itens.length === 0) {
    throw new HttpError(422, 'A interpretação não trouxe nenhum item. Reescreva o pedido com mais detalhes.', { codigo: 'interpretacao_vazia' });
  }
  for (const it of interpretacao.itens) {
    if (it.quantidadeInformada && !(it.quantidade > 0)) {
      throw invalido(`O item “${it.descricao}” diz ter quantidade informada, mas a quantidade não é maior que zero.`);
    }
    if (!it.descricao.trim()) throw invalido('Há um item sem descrição.');
  }

  const id = await transacao(pool, async (c) => {
    const ped = await c.query(
      `INSERT INTO pedidos (texto_original, entrega_local, prazo, avisos, modelo_ia, interpretacao_bruta, criado_por)
       VALUES ($1, $2, $3, $4::jsonb, $5, $6::jsonb, $7) RETURNING id`,
      [texto, interpretacao.entregaLocal ?? '', interpretacao.prazo ?? '', JSON.stringify(interpretacao.avisos ?? []), modelo,
        JSON.stringify(interpretacao), criadoPor ?? null]);
    const pedidoId = Number(ped.rows[0].id);

    const idPorDescricao = new Map();
    let posicao = 0;
    for (const it of interpretacao.itens) {
      posicao += 1;
      const r = await c.query(
        `INSERT INTO pedido_itens (pedido_id, posicao, chave, descricao, quantidade_informada, quantidade, unidade, especificacoes, faltando)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb) RETURNING id`,
        [pedidoId, posicao, `${slug(it.descricao)}-${posicao}`, it.descricao.trim(), it.quantidadeInformada,
          it.quantidadeInformada ? it.quantidade : null, it.unidade ?? '', JSON.stringify(it.especificacoes ?? []), JSON.stringify(it.faltando ?? [])]);
      idPorDescricao.set(semAcento(it.descricao), Number(r.rows[0].id));
    }

    for (const p of interpretacao.perguntas ?? []) {
      const alvo = semAcento(p.item);
      const itemId = alvo ? [...idPorDescricao].find(([d]) => d.includes(alvo) || alvo.includes(d))?.[1] ?? null : null;
      await c.query(
        `INSERT INTO pedido_perguntas (pedido_id, pedido_item_id, topico, texto) VALUES ($1, $2, $3, $4)`,
        [pedidoId, itemId, p.topico, p.texto]);
    }
    await auditar(c, criadoPor, 'pedido_criado', 'pedido', pedidoId, { itens: interpretacao.itens.length, modelo });
    return pedidoId;
  });
  return obterPedido(pool, id);
}

function exigirInterpretado(ped) {
  if (ped.status !== 'interpretado') {
    throw conflito(`O pedido já está “${ped.status}” e não pode mais ser alterado.`);
  }
}

export async function atualizarPedido(pool, id, { entregaLocal, prazo }) {
  await transacao(pool, async (c) => {
    exigirInterpretado(await travarPedido(c, id));
    await c.query(
      `UPDATE pedidos SET entrega_local = COALESCE($2, entrega_local), prazo = COALESCE($3, prazo) WHERE id = $1`,
      [id, entregaLocal ?? null, prazo ?? null]);
  });
  return obterPedido(pool, id);
}

export async function atualizarItem(pool, id, posicao, { quantidade, unidade }) {
  await transacao(pool, async (c) => {
    exigirInterpretado(await travarPedido(c, id));
    const r = await c.query(
      `UPDATE pedido_itens SET quantidade_informada = true, quantidade = $3, unidade = COALESCE($4, unidade)
       WHERE pedido_id = $1 AND posicao = $2`, [id, posicao, quantidade, unidade ?? null]);
    if (r.rowCount === 0) throw naoEncontrado('Item não encontrado neste pedido.');
  });
  return obterPedido(pool, id);
}

export async function responderPergunta(pool, id, perguntaId, resposta) {
  await transacao(pool, async (c) => {
    exigirInterpretado(await travarPedido(c, id));
    const r = await c.query(
      `UPDATE pedido_perguntas SET resposta = $3, respondida_em = now() WHERE id = $2 AND pedido_id = $1`, [id, perguntaId, resposta]);
    if (r.rowCount === 0) throw naoEncontrado('Pergunta não encontrada neste pedido.');
  });
  return obterPedido(pool, id);
}

export async function aprovarPedido(pool, id, aprovadoPor) {
  await transacao(pool, async (c) => {
    exigirInterpretado(await travarPedido(c, id));
    const { rows } = await c.query(
      `SELECT posicao, descricao FROM pedido_itens WHERE pedido_id = $1 AND NOT quantidade_informada ORDER BY posicao`, [id]);
    if (rows.length > 0) {
      throw conflito('Informe a quantidade de todos os itens antes de aprovar o pedido.', rows.map((r) => ({ posicao: r.posicao, descricao: r.descricao })));
    }
    await c.query(`UPDATE pedidos SET status = 'aprovado', aprovado_por = $2, aprovado_em = now() WHERE id = $1`, [id, aprovadoPor]);
    await auditar(c, aprovadoPor, 'pedido_aprovado', 'pedido', id);
  });
  return obterPedido(pool, id);
}

// ---------- envios ----------
function envioParaApi(e) {
  return {
    id: Number(e.id),
    pedidoId: Number(e.pedido_id),
    fornecedor: { codigo: e.fornecedor_codigo, nome: e.fornecedor_nome, statusGeral: e.fornecedor_status },
    canal: e.canal,
    status: e.status,
    mensagem: e.mensagem,
    enviadoEm: iso(e.enviado_em),
    respondidoEm: iso(e.respondido_em)
  };
}

const COLUNAS_ENVIO = `e.id, e.pedido_id, e.canal, e.status, e.mensagem, e.enviado_em, e.respondido_em,
  f.codigo AS fornecedor_codigo, f.nome AS fornecedor_nome, f.status_geral AS fornecedor_status`;

export async function listarEnvios(db, pedidoId) {
  const ped = await db.query('SELECT 1 FROM pedidos WHERE id = $1', [pedidoId]);
  if (ped.rowCount === 0) throw naoEncontrado('Pedido não encontrado.');
  const { rows } = await db.query(
    `SELECT ${COLUNAS_ENVIO} FROM envios e JOIN fornecedores f ON f.id = e.fornecedor_id WHERE e.pedido_id = $1 ORDER BY e.id`, [pedidoId]);
  return rows.map(envioParaApi);
}

export async function prepararEnvios(pool, pedidoId, { fornecedores, canal, responsavel }) {
  const criados = await transacao(pool, async (c) => {
    const ped = await travarPedido(c, pedidoId);
    if (!['aprovado', 'enviado', 'comparado'].includes(ped.status)) {
      throw conflito('O pedido precisa ser aprovado por uma pessoa antes de preparar envios a fornecedores.');
    }
    const forn = await c.query(
      `SELECT id, codigo, nome, status_geral, canal_cotacao FROM fornecedores WHERE codigo = ANY($1::text[])`, [fornecedores]);
    const achados = new Map(forn.rows.map((f) => [f.codigo, f]));
    const faltam = fornecedores.filter((cod) => !achados.has(cod));
    if (faltam.length) throw naoEncontrado(`Fornecedor(es) não encontrado(s): ${faltam.join(', ')}.`);
    const inativos = forn.rows.filter((f) => f.status_geral === 'inativo').map((f) => f.codigo);
    if (inativos.length) throw conflito(`Fornecedor(es) inativo(s), não é possível enviar: ${inativos.join(', ')}.`);
    const jaTem = await c.query('SELECT f.codigo FROM envios e JOIN fornecedores f ON f.id = e.fornecedor_id WHERE e.pedido_id = $1 AND f.codigo = ANY($2::text[])', [pedidoId, fornecedores]);
    if (jaTem.rowCount) throw conflito(`Já existe envio deste pedido para: ${jaTem.rows.map((r) => r.codigo).join(', ')}.`);

    const pedido = await obterPedido(c, pedidoId);
    const mensagem = montarMensagem({ itens: pedido.itens, perguntas: pedido.perguntas, entregaLocal: pedido.entregaLocal, prazo: pedido.prazo });
    const ids = [];
    for (const cod of fornecedores) {
      const f = achados.get(cod);
      const r = await c.query(
        `INSERT INTO envios (pedido_id, fornecedor_id, canal, mensagem) VALUES ($1, $2, $3, $4) RETURNING id`,
        [pedidoId, f.id, canal ?? f.canal_cotacao ?? null, mensagem]);
      ids.push(Number(r.rows[0].id));
    }
    await auditar(c, responsavel, 'envios_preparados', 'pedido', pedidoId, { fornecedores });
    return ids;
  });
  const { rows } = await pool.query(
    `SELECT ${COLUNAS_ENVIO} FROM envios e JOIN fornecedores f ON f.id = e.fornecedor_id WHERE e.id = ANY($1::bigint[]) ORDER BY e.id`, [criados]);
  const envios = rows.map(envioParaApi);
  return {
    envios,
    avisos: envios.filter((e) => e.fornecedor.statusGeral !== 'verificado').map((e) => `${e.fornecedor.codigo} ainda não foi verificado (status: ${e.fornecedor.statusGeral}).`)
  };
}

export async function atualizarEnvio(pool, envioId, { status, canal, responsavel }) {
  await transacao(pool, async (c) => {
    const { rows } = await c.query('SELECT * FROM envios WHERE id = $1 FOR UPDATE', [envioId]);
    if (rows.length === 0) throw naoEncontrado('Envio não encontrado.');
    const e = rows[0];
    const permitido = (status === 'enviado' && e.status === 'preparado') || (status === 'sem_resposta' && e.status === 'enviado');
    if (!permitido) throw conflito(`Não é possível passar o envio de “${e.status}” para “${status}”.`);
    if (status === 'enviado') {
      await c.query(`UPDATE envios SET status = 'enviado', enviado_em = now(), canal = COALESCE($2, canal) WHERE id = $1`, [envioId, canal ?? null]);
      const ped = await travarPedido(c, e.pedido_id);
      if (ped.status === 'aprovado') await c.query(`UPDATE pedidos SET status = 'enviado' WHERE id = $1`, [e.pedido_id]);
    } else {
      await c.query(`UPDATE envios SET status = 'sem_resposta' WHERE id = $1`, [envioId]);
    }
    await auditar(c, responsavel, `envio_${status}`, 'envio', envioId, { canal: canal ?? e.canal });
  });
  const { rows } = await pool.query(`SELECT ${COLUNAS_ENVIO} FROM envios e JOIN fornecedores f ON f.id = e.fornecedor_id WHERE e.id = $1`, [envioId]);
  return envioParaApi(rows[0]);
}

// ---------- propostas ----------
export async function registrarProposta(pool, envioId, d) {
  const resultado = await transacao(pool, async (c) => {
    const env = await c.query('SELECT * FROM envios WHERE id = $1 FOR UPDATE', [envioId]);
    if (env.rowCount === 0) throw naoEncontrado('Envio não encontrado.');
    const envio = env.rows[0];
    if (!['enviado', 'respondido', 'sem_resposta'].includes(envio.status)) {
      throw conflito('Marque o envio como enviado antes de registrar a proposta recebida.');
    }
    const itensPedido = await c.query('SELECT id, posicao FROM pedido_itens WHERE pedido_id = $1', [envio.pedido_id]);
    const idPorPosicao = new Map(itensPedido.rows.map((i) => [i.posicao, Number(i.id)]));
    for (const it of d.itens) {
      if (it.posicaoItem !== undefined && !idPorPosicao.has(it.posicaoItem)) {
        throw invalido(`O pedido não tem o item de posição ${it.posicaoItem}.`);
      }
    }

    const ver = await c.query('SELECT coalesce(max(versao), 0) + 1 AS v FROM propostas WHERE envio_id = $1', [envioId]);
    const versao = ver.rows[0].v;
    const prop = await c.query(
      `INSERT INTO propostas (envio_id, versao, formato, numero_documento, emissao, validade, total_a_prazo, preco_a_vista_total,
         desconto_a_vista_percentual, frete, frete_incluso, frete_gratis_acima, prazo_entrega_dias, condicao_pagamento, observacoes_originais, documento_ref)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id`,
      [envioId, versao, d.formato, d.numeroDocumento ?? null, d.emissao ?? null, d.validade ?? null, d.totalAPrazo ?? null,
        d.precoAVistaTotal ?? null, d.descontoAVistaPercentual ?? null, d.frete ?? null, d.freteIncluso ?? null,
        d.freteGratisAcima ?? null, d.prazoEntregaDias ?? null, d.condicaoPagamento ?? null, d.observacoesOriginais ?? null, d.documentoRef ?? null]);
    const propostaId = Number(prop.rows[0].id);

    let pendentes = 0;
    for (const it of d.itens) {
      const r = await c.query(
        `INSERT INTO proposta_itens (proposta_id, pedido_item_id, descricao_original, quantidade, unidade_escrita, unidade_inferida,
           origem_unidade, unidade_do_preco, preco_unitario, fator_para_base, total_escrito, trecho_documento, ambiguidade)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
        [propostaId, it.posicaoItem !== undefined ? idPorPosicao.get(it.posicaoItem) : null, it.descricaoOriginal, it.quantidade ?? null,
          it.unidadeEscrita ?? null, it.unidadeInferida ?? null, it.origemUnidade ?? null, it.unidadeDoPreco, it.precoUnitario,
          it.fatorParaBase ?? 1, it.totalEscrito ?? null, it.trechoDocumento ?? null, it.ambiguidade ?? null]);
      if (it.ambiguidade) {
        pendentes += 1;
        await c.query(`INSERT INTO proposta_ambiguidades (proposta_id, proposta_item_id, descricao) VALUES ($1, $2, $3)`,
          [propostaId, Number(r.rows[0].id), `${it.descricaoOriginal}: ${it.ambiguidade}`]);
      }
    }
    for (const texto of d.ambiguidades) {
      pendentes += 1;
      await c.query(`INSERT INTO proposta_ambiguidades (proposta_id, descricao) VALUES ($1, $2)`, [propostaId, texto]);
    }

    await c.query(`UPDATE envios SET status = 'respondido', respondido_em = now() WHERE id = $1`, [envioId]);
    const ped = await travarPedido(c, envio.pedido_id);
    if (ped.status === 'enviado') await c.query(`UPDATE pedidos SET status = 'comparado' WHERE id = $1`, [envio.pedido_id]);
    await auditar(c, d.registradaPor, 'proposta_registrada', 'proposta', propostaId, { envioId, versao, itens: d.itens.length });

    // Aviso (não bloqueia): o total do documento deveria bater com a soma dos itens mais o frete.
    const avisos = [];
    const comValores = d.itens.filter((i) => i.quantidade !== undefined);
    if (d.totalAPrazo !== undefined && comValores.length === d.itens.length) {
      const soma = comValores.reduce((a, i) => a + i.quantidade * i.precoUnitario, 0) + (d.frete ?? 0);
      if (Math.abs(soma - d.totalAPrazo) > 0.01) {
        avisos.push(`O total informado (${d.totalAPrazo.toFixed(2)}) não confere com a soma dos itens mais o frete (${soma.toFixed(2)}).`);
      }
    }
    return { propostaId, versao, ambiguidadesPendentes: pendentes, avisos };
  });
  return resultado;
}

export async function listarAmbiguidades(db, propostaId) {
  const p = await db.query('SELECT 1 FROM propostas WHERE id = $1', [propostaId]);
  if (p.rowCount === 0) throw naoEncontrado('Proposta não encontrada.');
  const { rows } = await db.query(
    `SELECT id, descricao, resolvida, resolucao, resolvida_por, resolvida_em FROM proposta_ambiguidades WHERE proposta_id = $1 ORDER BY id`, [propostaId]);
  return rows.map((a) => ({ id: Number(a.id), descricao: a.descricao, resolvida: a.resolvida, resolucao: a.resolucao, resolvidaPor: a.resolvida_por, resolvidaEm: iso(a.resolvida_em) }));
}

export async function resolverAmbiguidade(pool, id, { resolucao, resolvidaPor }) {
  return transacao(pool, async (c) => {
    const { rows } = await c.query('SELECT * FROM proposta_ambiguidades WHERE id = $1 FOR UPDATE', [id]);
    if (rows.length === 0) throw naoEncontrado('Ambiguidade não encontrada.');
    if (rows[0].resolvida) throw conflito('Esta ambiguidade já foi resolvida.');
    await c.query(
      `UPDATE proposta_ambiguidades SET resolvida = true, resolucao = $2, resolvida_por = $3, resolvida_em = now() WHERE id = $1`,
      [id, resolucao, resolvidaPor]);
    await auditar(c, resolvidaPor, 'ambiguidade_resolvida', 'ambiguidade', id, { propostaId: Number(rows[0].proposta_id) });
    return { id: Number(id), resolvida: true, resolucao, resolvidaPor };
  });
}

// ---------- comparação e aprovação da compra ----------
export async function compararPedido(db, pedidoId, { criterio = 'total', hoje }) {
  const ped = await obterPedido(db, pedidoId);
  if (ped.status === 'interpretado') throw conflito('O pedido ainda não foi aprovado: não há o que comparar.');
  if (ped.itens.some((i) => !i.quantidadeInformada)) throw conflito('Há itens sem quantidade: não é possível comparar totais.');

  const itens = (await db.query('SELECT id, chave, descricao, quantidade, unidade FROM pedido_itens WHERE pedido_id = $1 ORDER BY posicao', [pedidoId])).rows;
  const props = (await db.query(
    `SELECT p.id, p.versao, to_char(p.validade, 'YYYY-MM-DD') AS validade, p.prazo_entrega_dias, p.frete, p.frete_incluso, p.frete_gratis_acima,
            p.desconto_a_vista_percentual, p.preco_a_vista_total,
            f.codigo AS fornecedor_codigo, f.nome AS fornecedor_nome, f.status_geral AS fornecedor_status
     FROM propostas p JOIN envios e ON e.id = p.envio_id JOIN fornecedores f ON f.id = e.fornecedor_id
     WHERE e.pedido_id = $1 AND p.versao = (SELECT max(versao) FROM propostas WHERE envio_id = p.envio_id)
     ORDER BY p.id`, [pedidoId])).rows;
  const ids = props.map((p) => Number(p.id));
  const itensProp = ids.length ? (await db.query(
    `SELECT proposta_id, pedido_item_id, preco_unitario, unidade_do_preco, fator_para_base, quantidade, ambiguidade
     FROM proposta_itens WHERE proposta_id = ANY($1::bigint[]) ORDER BY id`, [ids])).rows : [];
  const pend = ids.length ? (await db.query(
    `SELECT proposta_id, descricao FROM proposta_ambiguidades WHERE proposta_id = ANY($1::bigint[]) AND NOT resolvida ORDER BY id`, [ids])).rows : [];

  const completas = props.map((p) => ({
    ...p,
    itens: itensProp.filter((i) => String(i.proposta_id) === String(p.id)),
    ambiguidades_pendentes: pend.filter((a) => String(a.proposta_id) === String(p.id)).map((a) => a.descricao)
  }));

  const resultado = compararPropostas(montarPedidoParaComparar(itens), montarPropostasParaComparar(completas, itens), { hoje, criterio });
  const extra = new Map(completas.map((p) => [String(p.id), p]));
  resultado.propostas = resultado.propostas.map((a) => {
    const p = extra.get(a.id);
    return { ...a, propostaId: Number(a.id), versao: p.versao, fornecedorCodigo: p.fornecedor_codigo, ambiguidadesPendentes: p.ambiguidades_pendentes };
  });
  return { pedido: { id: Number(pedidoId), status: ped.status }, resultado };
}

export async function aprovarCompra(pool, pedidoId, { propostaId, aprovadoPor, observacao }, { hoje }) {
  return transacao(pool, async (c) => {
    const ped = await travarPedido(c, pedidoId);
    if (!['enviado', 'comparado'].includes(ped.status)) {
      throw conflito(ped.status === 'encerrado' ? 'A compra deste pedido já foi aprovada.' : `O pedido está “${ped.status}”: não é possível aprovar a compra agora.`);
    }
    const { resultado } = await compararPedido(c, pedidoId, { hoje });
    const prop = resultado.propostas.find((p) => p.propostaId === propostaId);
    if (!prop) throw conflito('A proposta não pertence a este pedido ou não é a versão mais recente do fornecedor.');
    if (!prop.comparavel) throw conflito(`A proposta cotou apenas ${prop.cobertura.cotados} de ${prop.cobertura.total} itens.`);
    if (prop.validade.vencida) throw conflito(`A proposta está vencida desde ${prop.validade.data}.`);
    if (prop.ambiguidadesPendentes.length > 0) {
      throw conflito('Resolva as ambiguidades da proposta antes de aprovar a compra.', prop.ambiguidadesPendentes);
    }
    await c.query(`INSERT INTO aprovacoes (pedido_id, proposta_id, aprovado_por, observacao) VALUES ($1, $2, $3, $4)`,
      [pedidoId, propostaId, aprovadoPor, observacao ?? null]);
    await c.query(`UPDATE pedidos SET status = 'encerrado' WHERE id = $1`, [pedidoId]);
    await auditar(c, aprovadoPor, 'compra_aprovada', 'pedido', pedidoId, { propostaId, fornecedor: prop.fornecedorCodigo, total: prop.total });
    return { pedidoId: Number(pedidoId), propostaId, fornecedor: { codigo: prop.fornecedorCodigo, nome: prop.fornecedor }, total: prop.total, aprovadoPor, status: 'encerrado' };
  });
}
