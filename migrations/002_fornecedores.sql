-- Base de fornecedores. Os dados iniciais são "fornecidos, não verificados".
-- O status geral é calculado pelo banco a partir das três verificações.

CREATE TABLE fornecedores (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  codigo TEXT NOT NULL UNIQUE CHECK (codigo ~ '^F[0-9]{2,}$'),
  nome TEXT NOT NULL CHECK (length(btrim(nome)) > 0),
  categoria TEXT NOT NULL CHECK (categoria IN
    ('construcao_geral', 'home_center', 'fixadores', 'bombas', 'madeiras', 'eletrica', 'hidraulica', 'outra')),
  logradouro TEXT,
  bairro TEXT,
  cidade TEXT NOT NULL DEFAULT 'Maceió',
  uf TEXT NOT NULL DEFAULT 'AL' CHECK (uf ~ '^[A-Z]{2}$'),
  cep TEXT CHECK (cep IS NULL OR cep ~ '^[0-9]{5}-[0-9]{3}$'),
  telefone TEXT,
  tipo_telefone TEXT CHECK (tipo_telefone IS NULL OR tipo_telefone IN ('fixo', 'celular', 'fora_do_padrao')),
  canal_cotacao TEXT CHECK (canal_cotacao IS NULL OR canal_cotacao IN
    ('whatsapp', 'email', 'telefone', 'portal', 'visita', 'outro')),
  contato_comercial TEXT,
  site TEXT,
  cnpj TEXT UNIQUE CHECK (cnpj IS NULL OR cnpj ~ '^[0-9]{14}$'),
  produtos_atendidos TEXT,
  fonte TEXT,
  data_cadastro DATE NOT NULL DEFAULT CURRENT_DATE,
  verificacao_existencia TEXT NOT NULL DEFAULT 'pendente'
    CHECK (verificacao_existencia IN ('pendente', 'ok', 'falhou')),
  verificacao_contato TEXT NOT NULL DEFAULT 'pendente'
    CHECK (verificacao_contato IN ('pendente', 'ok', 'sem_resposta', 'numero_invalido')),
  verificacao_capacidade TEXT NOT NULL DEFAULT 'pendente'
    CHECK (verificacao_capacidade IN ('pendente', 'confirmada', 'nao_confirmada')),
  status_geral TEXT GENERATED ALWAYS AS (
    CASE
      WHEN verificacao_existencia = 'falhou' THEN 'inativo'
      WHEN verificacao_existencia = 'ok' AND verificacao_contato = 'ok' AND verificacao_capacidade = 'confirmada'
        THEN 'verificado'
      WHEN verificacao_contato IN ('sem_resposta', 'numero_invalido') THEN 'sem_resposta'
      WHEN verificacao_existencia = 'ok' OR verificacao_contato = 'ok' OR verificacao_capacidade = 'confirmada'
        THEN 'em_verificacao'
      ELSE 'pendente'
    END
  ) STORED,
  ultima_verificacao DATE,
  responsavel TEXT,
  alertas TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX fornecedores_status_idx ON fornecedores (status_geral);
CREATE INDEX fornecedores_categoria_idx ON fornecedores (categoria);

CREATE TRIGGER fornecedores_updated_at BEFORE UPDATE ON fornecedores
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
