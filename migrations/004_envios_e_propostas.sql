-- Envios do pedido aos fornecedores e propostas recebidas.
-- Regra do banco: só existe envio de pedido já aprovado por uma pessoa.

CREATE TABLE envios (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  pedido_id BIGINT NOT NULL REFERENCES pedidos (id) ON DELETE CASCADE,
  fornecedor_id BIGINT NOT NULL REFERENCES fornecedores (id) ON DELETE RESTRICT,
  canal TEXT CHECK (canal IS NULL OR canal IN ('whatsapp', 'email', 'telefone', 'portal', 'visita', 'outro')),
  mensagem TEXT NOT NULL CHECK (length(btrim(mensagem)) > 0),
  status TEXT NOT NULL DEFAULT 'preparado' CHECK (status IN ('preparado', 'enviado', 'respondido', 'sem_resposta')),
  enviado_em TIMESTAMPTZ,
  respondido_em TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (pedido_id, fornecedor_id),
  CONSTRAINT envio_data_coerente CHECK (status NOT IN ('enviado', 'respondido') OR enviado_em IS NOT NULL),
  CONSTRAINT resposta_depois_do_envio CHECK (
    respondido_em IS NULL OR (enviado_em IS NOT NULL AND respondido_em >= enviado_em)
  )
);

CREATE FUNCTION exigir_pedido_aprovado() RETURNS trigger AS $$
DECLARE
  situacao TEXT;
BEGIN
  SELECT status INTO situacao FROM pedidos WHERE id = NEW.pedido_id;
  IF situacao IS NULL OR situacao NOT IN ('aprovado', 'enviado', 'comparado', 'encerrado') THEN
    RAISE EXCEPTION 'O pedido % ainda não foi aprovado por uma pessoa: não pode ser enviado a fornecedores.', NEW.pedido_id
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER envios_exigem_pedido_aprovado BEFORE INSERT ON envios
  FOR EACH ROW EXECUTE FUNCTION exigir_pedido_aprovado();
CREATE TRIGGER envios_updated_at BEFORE UPDATE ON envios
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE INDEX envios_pedido_idx ON envios (pedido_id);
CREATE INDEX envios_fornecedor_idx ON envios (fornecedor_id);

CREATE TABLE propostas (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  envio_id BIGINT NOT NULL REFERENCES envios (id) ON DELETE CASCADE,
  versao INTEGER NOT NULL DEFAULT 1 CHECK (versao > 0),
  formato TEXT NOT NULL CHECK (formato IN
    ('pdf_sistema', 'foto', 'whatsapp_texto', 'whatsapp_audio', 'email', 'planilha', 'portal', 'outro')),
  recebida_em TIMESTAMPTZ NOT NULL DEFAULT now(),
  numero_documento TEXT,
  emissao DATE,
  validade DATE,
  total_a_prazo NUMERIC(12, 2) CHECK (total_a_prazo IS NULL OR total_a_prazo >= 0),
  preco_a_vista_total NUMERIC(12, 2) CHECK (preco_a_vista_total IS NULL OR preco_a_vista_total >= 0),
  desconto_a_vista_percentual NUMERIC(5, 2)
    CHECK (desconto_a_vista_percentual IS NULL OR desconto_a_vista_percentual BETWEEN 0 AND 100),
  frete NUMERIC(12, 2) CHECK (frete IS NULL OR frete >= 0),
  frete_incluso BOOLEAN,
  frete_gratis_acima NUMERIC(12, 2) CHECK (frete_gratis_acima IS NULL OR frete_gratis_acima >= 0),
  prazo_entrega_dias INTEGER CHECK (prazo_entrega_dias IS NULL OR prazo_entrega_dias >= 0),
  condicao_pagamento TEXT,
  observacoes_originais TEXT,
  documento_ref TEXT,
  modelo_ia TEXT,
  conferida_por TEXT,
  conferida_em TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (envio_id, versao),
  CONSTRAINT validade_depois_da_emissao CHECK (validade IS NULL OR emissao IS NULL OR validade >= emissao)
);

CREATE TRIGGER propostas_updated_at BEFORE UPDATE ON propostas
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE INDEX propostas_envio_idx ON propostas (envio_id);

CREATE TABLE proposta_itens (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  proposta_id BIGINT NOT NULL REFERENCES propostas (id) ON DELETE CASCADE,
  pedido_item_id BIGINT REFERENCES pedido_itens (id) ON DELETE SET NULL,
  descricao_original TEXT NOT NULL CHECK (length(btrim(descricao_original)) > 0),
  quantidade NUMERIC(14, 3) CHECK (quantidade IS NULL OR quantidade > 0),
  unidade_escrita TEXT,
  unidade_inferida TEXT,
  origem_unidade TEXT CHECK (origem_unidade IS NULL OR origem_unidade IN ('tabela', 'descricao', 'observacao', 'inferido')),
  unidade_do_preco TEXT NOT NULL DEFAULT '',
  preco_unitario NUMERIC(14, 4) NOT NULL CHECK (preco_unitario >= 0),
  fator_para_base NUMERIC(14, 6) NOT NULL DEFAULT 1 CHECK (fator_para_base > 0),
  total_escrito NUMERIC(12, 2) CHECK (total_escrito IS NULL OR total_escrito >= 0),
  trecho_documento TEXT,
  ambiguidade TEXT,
  UNIQUE (id, proposta_id)
);

CREATE INDEX proposta_itens_proposta_idx ON proposta_itens (proposta_id);

CREATE TABLE proposta_ambiguidades (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  proposta_id BIGINT NOT NULL REFERENCES propostas (id) ON DELETE CASCADE,
  proposta_item_id BIGINT,
  descricao TEXT NOT NULL CHECK (length(btrim(descricao)) > 0),
  resolvida BOOLEAN NOT NULL DEFAULT false,
  resolucao TEXT,
  resolvida_por TEXT,
  resolvida_em TIMESTAMPTZ,
  FOREIGN KEY (proposta_item_id, proposta_id) REFERENCES proposta_itens (id, proposta_id) ON DELETE CASCADE,
  CONSTRAINT resolucao_completa CHECK (
    NOT resolvida OR (resolucao IS NOT NULL AND resolvida_por IS NOT NULL AND resolvida_em IS NOT NULL)
  )
);

CREATE INDEX proposta_ambiguidades_proposta_idx ON proposta_ambiguidades (proposta_id);
