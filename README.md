# Gestão Acadêmica (protótipo)

Sistema de notas, médias e boletins para Ensino Fundamental. **Somente dados fictícios.**

Vitrine: https://eliteflick.github.io/gestao-academica/  
Sistema: https://eliteflick.github.io/gestao-academica/sistema/

## Telas
Login (aluno por matrícula, equipe por e-mail), primeiro acesso, segundo fator para administradores,
painel, alunos, turmas, disciplinas, equipe, lançamento de notas, médias e recuperação,
encerramento e reabertura, regras acadêmicas, auditoria e boletim do aluno.

## Ainda não existe
Recuperação de senha por e-mail, importação CSV/XLSX, fotos e documentos, relatórios em PDF e Excel,
notificações, cadastro de novo ano letivo pela tela e frequência.

## Desenvolvimento
    npm install
    npm run dev      # precisa de ALLOWED_ORIGIN=http://localhost:5173 nas funções para login de aluno
    npm test
    npm run build    # saída em dist/

Publicação: o conteúdo de `dist/` vai para o branch `gh-pages`.

## Banco (Supabase)
- `supabase/migrations/`: tabelas, permissões (RLS), auditoria, cálculos e contas
- `supabase/functions/`: `student-login` e `admin-accounts`
- `supabase/tests/teste_regras_e_acessos.sql`: 44 verificações; desfaz tudo no final (o relatório aparece como mensagem de erro `RELATORIO:`)

## Ajustes manuais no painel do Supabase (pendentes)
1. Desativar o cadastro público.
2. Habilitar o encaminhamento de IP e revisar os limites de tentativas.
3. Configurar SMTP próprio para a recuperação de senha.

## Regras padrão (confirmar com o regimento)
Média 6,0; escala de 0 a 10; 1 casa decimal (meio arredonda para cima), arredondando no fechamento de
bimestre e semestre e na média final. Recuperação semestral: vale a maior nota. Recuperação final:
(média anual + recuperação) / 2, mínimo 5,0. Frequência não é controlada: aprovação é apenas por nota.
