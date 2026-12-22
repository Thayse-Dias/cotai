// Rótulos em português para os códigos que a API devolve.
export const CATEGORIAS = {
  construcao_geral: 'Construção geral', home_center: 'Home center', fixadores: 'Fixadores e parafusos', bombas: 'Bombas',
  madeiras: 'Madeiras', eletrica: 'Elétrica', hidraulica: 'Hidráulica', outra: 'Outra'
};
export const STATUS_FORNECEDOR = { pendente: 'Pendente', em_verificacao: 'Em verificação', sem_resposta: 'Sem resposta', verificado: 'Verificado', inativo: 'Inativo' };
export const STATUS_PEDIDO = { interpretado: 'Interpretado', aprovado: 'Aprovado', enviado: 'Enviado', comparado: 'Comparado', encerrado: 'Encerrado', cancelado: 'Cancelado' };
export const VERIF_EXISTENCIA = { pendente: 'Pendente', ok: 'OK', falhou: 'Falhou' };
export const VERIF_CONTATO = { pendente: 'Pendente', ok: 'OK', sem_resposta: 'Sem resposta', numero_invalido: 'Número inválido' };
export const VERIF_CAPACIDADE = { pendente: 'Pendente', confirmada: 'Confirmada', nao_confirmada: 'Não confirmada' };
export const TOPICOS = {
  quantidade: 'Quantidade', entrega: 'Entrega', especificacao: 'Especificação', medida: 'Medida',
  compatibilidade: 'Compatibilidade', marca: 'Marca', outro: 'Outro'
};
export const rotulo = (mapa, chave) => mapa[chave] ?? chave;
