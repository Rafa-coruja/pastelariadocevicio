# Site — Pastelaria Doce Vício (`www.pastelariadocevicio.com.br`)

Repositório independente do domínio principal da **Pastelaria Doce Vício**.

## Páginas disponíveis
- `/` (`index.html`) — Página inicial institucional (em construção) com acesso rápido à coleta de dados.
- `/coletadedados` (`coletadedados/index.html`) — **Coleta de Dados para Registro / Admissão de Novos Colaboradores**:
  - Formulário *mobile-first* para preenchimento no celular.
  - Botões de **Tirar Foto** (câmera) e **Anexar** (galeria/PDF) para todos os documentos exigidos.
  - Assinatura digital do candidato em tela.
  - **Área RH / Admin** (`/coletadedados/?admin=1`) integrada ao mesmo login Supabase da Intranet: preenchimento posterior dos dados da empresa/contrato, assinatura do responsável e geração de **Impressão / PDF para a Contabilidade** (ficha assinada + páginas dos anexos).

## Configuração do Banco de Dados (Supabase)
Execute o script [`supabase/coleta_dados_admissao.sql`](./supabase/coleta_dados_admissao.sql) no **SQL Editor** do projeto Supabase (`nzzzisrimvqdudjafmqm`) para criar a tabela `public.coletas_admissao`, o bucket privado `coletas-admissao` e as políticas RLS.
