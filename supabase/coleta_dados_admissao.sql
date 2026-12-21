-- =============================================================================
-- Coleta de Dados para Registro / Admissão — Intranet Pastelaria Doce Vício
-- Execute no SQL Editor do projeto Supabase (nzzzisrimvqdudjafmqm).
-- Script idempotente: seguro para reexecução.
-- =============================================================================

-- 1. Tabela principal de fichas de admissão
CREATE TABLE IF NOT EXISTS public.coletas_admissao (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  protocolo text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'aguardando_empresa'
    CHECK (status IN ('aguardando_empresa', 'aguardando_assinatura', 'concluido')),

  -- Dados preenchidos posteriormente pelo Admin / Empresa
  empresa text DEFAULT '',
  data_admissao date,
  funcao text DEFAULT '',
  sindicato text DEFAULT '',
  contrato_experiencia_dias integer,
  horario_trabalho_inicio text DEFAULT '',
  horario_trabalho_fim text DEFAULT '',
  horario_intervalo_inicio text DEFAULT '',
  horario_intervalo_fim text DEFAULT '',
  horario_sabado_inicio text DEFAULT '',
  horario_sabado_fim text DEFAULT '',
  salario text DEFAULT '',
  observacoes_admin text DEFAULT '',

  -- Dados pessoais preenchidos pelo Candidato
  nome text NOT NULL,
  cpf text DEFAULT '',
  endereco text NOT NULL,
  bairro text NOT NULL,
  fone text NOT NULL,
  cidade text NOT NULL,
  uf text NOT NULL DEFAULT 'MG',
  escolaridade text DEFAULT '',
  estado_civil text NOT NULL DEFAULT 'solteiro',
  nome_conjuge text DEFAULT '',

  -- Contribuição Sindical & Seguro Desemprego
  contribuicao_sindical boolean NOT NULL DEFAULT false,
  recebendo_seguro_desemprego boolean NOT NULL DEFAULT false,
  deu_entrada_seguro_desemprego boolean NOT NULL DEFAULT false,
  vezes_seguro_desemprego text DEFAULT '0',

  -- Filhos / Dependentes
  tem_filhos_menores_14 boolean NOT NULL DEFAULT false,
  qtd_filhos_menores_14 integer DEFAULT 0,
  filhos_idade_escolar boolean NOT NULL DEFAULT false,
  qtd_filhos_idade_escolar integer DEFAULT 0,

  -- Outros vínculos & Declaração
  outros_vinculos_empregaticios boolean NOT NULL DEFAULT false,
  declaracao_aceita boolean NOT NULL DEFAULT true,

  -- Documentos anexados (array JSONB: [{ categoria, categoriaLabel, nomeArquivo, path, mimeType, tamanho, enviadoEm }])
  anexos jsonb NOT NULL DEFAULT '[]'::jsonb,

  -- Assinaturas (paths no Storage privado 'coletas-admissao' ou dataURL)
  assinatura_candidato_path text DEFAULT '',
  assinado_candidato_em timestamptz,
  assinatura_responsavel_path text DEFAULT '',
  assinado_responsavel_em timestamptz,
  responsavel_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  responsavel_nome text DEFAULT '',

  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Índices para performance
CREATE INDEX IF NOT EXISTS idx_coletas_admissao_status_created
  ON public.coletas_admissao (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_coletas_admissao_nome
  ON public.coletas_admissao (nome);

-- Colunas adicionais conforme Ficha Cadastral completa (2 páginas)
ALTER TABLE public.coletas_admissao
  ADD COLUMN IF NOT EXISTS numero text DEFAULT '',
  ADD COLUMN IF NOT EXISTS complemento text DEFAULT '',
  ADD COLUMN IF NOT EXISTS cep text DEFAULT '',
  ADD COLUMN IF NOT EXISTS autodeclaracao_etnico_racial text DEFAULT '',
  ADD COLUMN IF NOT EXISTS idade_atual integer,
  ADD COLUMN IF NOT EXISTS possui_dependentes boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS dependente_conjuge boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS dependente_filhos boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS nao_trabalha_sabados boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS contrato_experiencia_tipo text DEFAULT '',
  ADD COLUMN IF NOT EXISTS cod_sindicato text DEFAULT '',
  ADD COLUMN IF NOT EXISTS cod_jornada text DEFAULT '',
  ADD COLUMN IF NOT EXISTS cod_horario text DEFAULT '';

-- Trigger para updated_at
CREATE OR REPLACE FUNCTION public.set_coletas_admissao_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_coletas_admissao_updated_at ON public.coletas_admissao;
CREATE TRIGGER trg_coletas_admissao_updated_at
  BEFORE UPDATE ON public.coletas_admissao
  FOR EACH ROW
  EXECUTE FUNCTION public.set_coletas_admissao_updated_at();

-- 2. Permissões de tabela e RLS
GRANT INSERT ON TABLE public.coletas_admissao TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.coletas_admissao TO authenticated;

ALTER TABLE public.coletas_admissao ENABLE ROW LEVEL SECURITY;

-- Candidato (anônimo ou autenticado) pode apenas enviar nova ficha
DROP POLICY IF EXISTS "coletas_insert_publico" ON public.coletas_admissao;
CREATE POLICY "coletas_insert_publico"
  ON public.coletas_admissao
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    status = 'aguardando_empresa'
    AND length(trim(nome)) > 1
  );

-- Apenas gestores/admins autorizados podem visualizar, editar e excluir fichas
DROP POLICY IF EXISTS "coletas_select_admin" ON public.coletas_admissao;
CREATE POLICY "coletas_select_admin"
  ON public.coletas_admissao
  FOR SELECT
  TO authenticated
  USING (
    app_auth.tem_permissao('admin_total')
    OR app_auth.tem_permissao('editar_funcionarios')
    OR app_auth.tem_permissao('ver_todos_documentos')
    OR app_auth.tem_permissao('editar_excluir_documentos')
  );

DROP POLICY IF EXISTS "coletas_update_admin" ON public.coletas_admissao;
CREATE POLICY "coletas_update_admin"
  ON public.coletas_admissao
  FOR UPDATE
  TO authenticated
  USING (
    app_auth.tem_permissao('admin_total')
    OR app_auth.tem_permissao('editar_funcionarios')
    OR app_auth.tem_permissao('editar_excluir_documentos')
  )
  WITH CHECK (
    app_auth.tem_permissao('admin_total')
    OR app_auth.tem_permissao('editar_funcionarios')
    OR app_auth.tem_permissao('editar_excluir_documentos')
  );

DROP POLICY IF EXISTS "coletas_delete_admin" ON public.coletas_admissao;
CREATE POLICY "coletas_delete_admin"
  ON public.coletas_admissao
  FOR DELETE
  TO authenticated
  USING (
    app_auth.tem_permissao('admin_total')
    OR app_auth.tem_permissao('editar_funcionarios')
    OR app_auth.tem_permissao('editar_excluir_documentos')
  );

-- 3. Bucket privado no Storage para documentos e assinaturas de admissão
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'coletas-admissao',
  'coletas-admissao',
  false,
  15728640, -- 15 MB por arquivo
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Políticas de Storage para 'coletas-admissao'
DROP POLICY IF EXISTS "coletas_storage_upload_publico" ON storage.objects;
CREATE POLICY "coletas_storage_upload_publico"
  ON storage.objects
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    bucket_id = 'coletas-admissao'
  );

DROP POLICY IF EXISTS "coletas_storage_select_admin" ON storage.objects;
CREATE POLICY "coletas_storage_select_admin"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'coletas-admissao'
    AND (
      app_auth.tem_permissao('admin_total')
      OR app_auth.tem_permissao('editar_funcionarios')
      OR app_auth.tem_permissao('ver_todos_documentos')
      OR app_auth.tem_permissao('editar_excluir_documentos')
    )
  );

DROP POLICY IF EXISTS "coletas_storage_update_admin" ON storage.objects;
CREATE POLICY "coletas_storage_update_admin"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'coletas-admissao'
    AND (
      app_auth.tem_permissao('admin_total')
      OR app_auth.tem_permissao('editar_funcionarios')
      OR app_auth.tem_permissao('editar_excluir_documentos')
    )
  )
  WITH CHECK (
    bucket_id = 'coletas-admissao'
    AND (
      app_auth.tem_permissao('admin_total')
      OR app_auth.tem_permissao('editar_funcionarios')
      OR app_auth.tem_permissao('editar_excluir_documentos')
    )
  );

DROP POLICY IF EXISTS "coletas_storage_delete_admin" ON storage.objects;
CREATE POLICY "coletas_storage_delete_admin"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'coletas-admissao'
    AND (
      app_auth.tem_permissao('admin_total')
      OR app_auth.tem_permissao('editar_funcionarios')
      OR app_auth.tem_permissao('editar_excluir_documentos')
    )
  );
