import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../config/database.js';
import { validar } from '../../http/validate.js';
import { naoEncontrado, invalido } from '../../http/errors.js';
import { listarFornecedores, buscarFornecedor, atualizarVerificacao, VALORES } from './suppliers.repository.js';

export const CATEGORIAS = ['construcao_geral', 'home_center', 'fixadores', 'bombas', 'madeiras', 'eletrica', 'hidraulica', 'outra'];
export const STATUS = ['pendente', 'em_verificacao', 'sem_resposta', 'verificado', 'inativo'];

const filtros = z.strictObject({ categoria: z.enum(CATEGORIAS).optional(), status: z.enum(STATUS).optional() });
const verificacao = z
  .strictObject({
    existencia: z.enum(VALORES.existencia).optional(),
    contato: z.enum(VALORES.contato).optional(),
    capacidade: z.enum(VALORES.capacidade).optional(),
    responsavel: z.string().trim().min(1, 'Informe quem fez a verificação.').max(100)
  })
  .refine((d) => d.existencia || d.contato || d.capacidade, { message: 'Informe pelo menos uma verificação.' });

const dataIso = (v) => (v ? String(v).slice(0, 10) : null);

export function fornecedorParaApi(f) {
  return {
    codigo: f.codigo,
    nome: f.nome,
    categoria: f.categoria,
    logradouro: f.logradouro,
    bairro: f.bairro,
    cidade: f.cidade,
    uf: f.uf,
    cep: f.cep,
    telefone: f.telefone,
    tipoTelefone: f.tipo_telefone,
    canalCotacao: f.canal_cotacao,
    contatoComercial: f.contato_comercial,
    site: f.site,
    cnpj: f.cnpj,
    produtosAtendidos: f.produtos_atendidos,
    fonte: f.fonte,
    dataCadastro: f.data_cadastro instanceof Date ? f.data_cadastro.toLocaleDateString('sv-SE') : dataIso(f.data_cadastro),
    verificacao: { existencia: f.verificacao_existencia, contato: f.verificacao_contato, capacidade: f.verificacao_capacidade },
    statusGeral: f.status_geral,
    ultimaVerificacao: f.ultima_verificacao instanceof Date ? f.ultima_verificacao.toLocaleDateString('sv-SE') : dataIso(f.ultima_verificacao),
    responsavel: f.responsavel,
    alertas: f.alertas
  };
}

const CODIGO = /^F[0-9]{2,}$/;
function codigoDaRota(valor) {
  if (!CODIGO.test(valor)) throw invalido('O código do fornecedor deve ter o formato F01, F02…');
  return valor;
}

export const fornecedoresRouter = Router();

fornecedoresRouter.get('/', async (req, res) => {
  const f = validar(filtros, req.query);
  const rows = await listarFornecedores(pool, f);
  res.json({ total: rows.length, fornecedores: rows.map(fornecedorParaApi) });
});

fornecedoresRouter.get('/:codigo', async (req, res) => {
  const f = await buscarFornecedor(pool, codigoDaRota(req.params.codigo));
  if (!f) throw naoEncontrado('Fornecedor não encontrado.');
  res.json(fornecedorParaApi(f));
});

fornecedoresRouter.patch('/:codigo/verificacao', async (req, res) => {
  const codigo = codigoDaRota(req.params.codigo);
  const dados = validar(verificacao, req.body);
  try {
    const f = await atualizarVerificacao(pool, codigo, dados);
    res.json(fornecedorParaApi(f));
  } catch (erro) {
    if (/não encontrado/.test(erro.message)) throw naoEncontrado('Fornecedor não encontrado.');
    throw erro;
  }
});
