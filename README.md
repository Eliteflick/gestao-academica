# Gestão Acadêmica: protótipo (Fase 2, banco de dados)

Ainda não há telas. Este pacote tem o banco, as permissões, a auditoria, os cálculos e as funções de conta.

## Conteúdo
- `supabase/migrations/`: tabelas, permissões (RLS), auditoria, notas e médias, arquivos, contas
- `supabase/functions/`: `student-login` (matrícula + senha) e `admin-accounts` (criar, bloquear, redefinir)
- `supabase/tests/teste_regras_e_acessos.sql`: 44 verificações com dados fictícios; desfaz tudo no final
  (o resultado aparece como uma mensagem de "erro" iniciada por `RELATORIO:`)

## Instalar em um projeto Supabase novo
    supabase link --project-ref SEU_REF
    supabase db push
    supabase functions deploy

## Ajustes manuais no painel do Supabase (ainda não feitos)
1. Desativar o cadastro público (Authentication > Sign In / Providers).
2. Ativar MFA TOTP (administradores só acessam dados com o 2º fator).
3. Habilitar o encaminhamento de IP e revisar os limites (Authentication > Rate Limits).
4. Configurar SMTP próprio para a recuperação de senha.
5. Definir o segredo `ALLOWED_ORIGIN` com o endereço do sistema.

## Regras padrão (configuráveis, confirmar com o regimento)
- Média 6,0; escala de 0 a 10; 1 casa decimal (meio arredonda para cima).
- Arredonda no fechamento de bimestre e semestre e na média final.
- Recuperação semestral: vale a maior entre a média e a recuperação.
- Recuperação final: (média anual + recuperação) / 2, mínimo 5,0.
- Somente a administração dispensa um aluno de uma avaliação.
- Frequência não é controlada: aprovação é apenas por nota.
