# Leva Nós · lançamento em Natal/RN

## Estado da entrega

A página pública de pré-lançamento e a lista de interesse são o primeiro estágio. Não há serviço de transporte ativo. A versão acadêmica permanece em `pnpm dev:demo` e `pnpm build:demo` (saída `dist-demo`). Nunca apontar o projeto público da Vercel para essa pasta. A seleção acontece na compilação, sem troca de modo pela URL.

## Etapa 1 · abrir a lista

1. O responsável deve definir a entidade operadora, canal de privacidade monitorado, finalidade, base legal, retenção dos dados e política para menores. Revisar aviso, termos de uso, direitos do titular e contratos de processamento com apoio jurídico. Incluir provedores de e-mail, fontes externas, hospedagem e eventuais transferências internacionais. Definir prazo de encerramento da lista e descarte de contas inativas.
2. Separar produção e homologação no Supabase e na Vercel. Não importar os cadastros acadêmicos como interessados, aprovações, viagens ou saldos. Decidir como avisar os usuários existentes sobre nova conta e como atender solicitações sobre a base antiga.
3. No banco novo, aplicar [a lista](supabase/migrations/20261208_launch_waitlist.sql) e depois [o controle de novas contas](supabase/migrations/20261211_registration_gate.sql). A pausa bloqueia também a criação de contas em Auth, inclusive pelo administrador. Não aplicar scripts de supabase/demo. O esquema privado não deve ser exposto na API. O arquivo scripts/test-db.sql é exclusivo para banco descartável de CI.
4. Ativar confirmação de e-mail, configurar domínio e remetente autenticado, SMTP transacional, limites e proteção contra abuso. Autorizar o domínio final e a recuperação em `/?auth=update-password`. Manter os endereços locais no ambiente de desenvolvimento. Testar cadastro, confirmação, recuperação e saída com caixas controladas. Verificar entregabilidade e rejeições.
5. Na Vercel usar `pnpm build`, saída `dist`, Node 22 atualizado e as variáveis de .env.example. Usar VITE_LAUNCH_SUPABASE_URL e VITE_LAUNCH_SUPABASE_PUBLISHABLE_KEY do projeto público separado, nome do operador e contato de privacidade. A lista começa desligada. A variável VITE_WAITLIST_ENABLED controla a interface. A lista começa fechada também no banco. Para abrir, execute como administrador `update leva_private.registration set accepting=true;`. Para pausar, use `false` no banco e na variável pública, preservando o nome e contato do operador para consulta e saída. Não revogue o acesso à função durante a pausa. Não tratar a variável como controle de acesso.
6. Testar em prévia com a lista ativada. A criação de conta não inscreve ninguém. Uma conta com e-mail confirmado entra ou sai pelo botão da página inicial. Validar persistência após recarregar, isolamento em duas contas, remoção após exclusão, acessibilidade e falhas de rede. O cadastro grava perfil declarado, que não serve como autorização de motorista.
7. Preparar o envio do aviso antes de divulgar a lista. Não há disparador de campanhas nesta entrega. Implementar tarefa de servidor com autorização restrita, consultar inscrições vigentes e e-mails confirmados imediatamente antes de enviar, excluir contas bloqueadas e cancelamentos, evitar duplicidade por campanha e registrar entregas e falhas. Incluir descadastro e limitar acesso da equipe. Nunca exportar e-mails para o navegador.
8. Aprovar a prévia, ativar em produção e verificar o domínio, cabeçalhos e métricas. A indexação está desativada durante a revisão. Liberar robots.txt e meta robots só com domínio e conteúdo finalizados. Para reverter, desativar novas entradas no servidor, preservar saídas e publicar o último pacote público validado.

## Etapa 2 · requisitos para o piloto com passageiros

| Frente | Responsável e evidência antes do piloto |
| --- | --- |
| Operação local | Operador e assessoria confirmam com a STTU o enquadramento da plataforma, cadastro, credenciamento, requisitos atuais de condutores e veículos, obrigações fiscais, seguros, taxas e relatórios. Registrar respostas e validade. |
| Financeiro | Definir preço mínimo, distância, tempo, espera, cancelamento, comissão, promoções, impostos, forma de repasse e estorno. Aprovar economia por corrida e capital para disputas. A tarifa acadêmica não é preço comercial. |
| Condutores | Verificar CNH com EAR, CRLV, antecedentes e critérios de elegibilidade. Contratar validação quando necessária. Criar revisão humana, vencimentos e suspensão. Restringir documentos e biometria, justificar coleta e retenção antes de implementar. |
| Corridas | Criar modelo próprio de produção. Cotação assinada no servidor com validade, pareamento por disponibilidade e proximidade, aceite atômico, PIN limitado por tentativas, cancelamentos, estados auditáveis e recuperação após desconexão. Uma corrida ativa por motorista. |
| Localização | Contratar mapas e rotas com capacidade comercial. GPS com permissão, precisão e idade da posição, proteção de coordenadas e compartilhamento temporário revogável. Validar tela bloqueada e segundo plano em Android e iOS. Planejar app nativo do motorista se a web não sustentar o rastreamento. |
| Pagamentos | Selecionar provedor que aceite a atividade e repasses a terceiros. Integrar sandbox, tokenização, Pix, assinaturas de webhook, conciliação e lançamentos imutáveis em centavos. Testar eventos duplicados, atrasados e estornos. Dinheiro requer acerto separado. |
| Proteção | Definir plantão, suporte e protocolo para acidentes, assédio, objetos perdidos e fraude. Validar chat, proteção dos contatos, alertas e responsáveis reais. Não anunciar monitoramento ou emergência sem equipe e testes. |
| Administração | Acesso por função, MFA para equipe, auditoria de decisões, gestão de documentos, atendimento, bloqueios, tarifas versionadas, cupons e disputas. Permissões e políticas revisadas no servidor. |
| Tecnologia | Monitorar disponibilidade, latência, erros e custos sem registrar dados sensíveis. Testar carga, concorrência, reconexão, aparelhos reais, leitor de tela, restauração de backup, incidentes e reversão. Isolar segredos e revisar dependências. |
| Piloto | Delimitar área, horário, condutores, passageiros convidados e critérios de parada. Conferir cada viagem, suporte e repasse. Suspender novas chamadas em caso de falha de localização, pagamento ou segurança, preservando atendimento das ativas. |

## Referências para validação

A [Lei Federal 13.640/2018](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13640.htm) trata da competência municipal e das condições do transporte. Em Natal, verificar a Lei 6.913/2019 e alterações, incluindo a [LC 230/2023](https://natal.rn.gov.br/storage/app/media/legislacao/anexos/LeiComplementar_20230824_230__republicado.pdf), com a [STTU](https://natal.rn.gov.br/sttu/secretaria-municipal-de-mobilidade-urbana). Consultar a [orientação da ANPD](https://www.gov.br/anpd/pt-br/assuntos/titular-de-dados) sobre atendimento ao titular. A lista de conferência não certifica regularidade jurídica.

## Recuperação

O teste de CI cria e restaura dados sintéticos em PostgreSQL temporário. Não copia dados hospedados.
Antes de abrir a lista, definir responsável, destino criptografado fora do repositório, frequência, retenção e tolerância à perda de dados. Validar uma restauração em projeto isolado com a lista fechada, verificando identidades do Auth, referências da lista, acesso anônimo negado, login, cancelamento e exclusão. Registrar o horário da última cópia e o tempo de recuperação. Não guardar exportações, senhas ou chaves no Git.

## Análise de motoristas

Após a migração de controle de cadastros, aplicar `20261212_driver_review.sql` no projeto de lançamento. A inscrição como motorista registra somente a intenção no momento do cadastro. A solicitação é voluntária e separada da lista de e-mail. Avançar significa que a pessoa pode passar à verificação documental, sem liberar viagens. Não usar esse resultado para autorizar trabalho, repasses ou coleta de documentos.

O operador deve verificar presencialmente ou por canal confiável a identidade de um revisor com conta confirmada antes de registrar o UUID em leva_private.reviewers (coluna account). Sem fator vinculado, o convite permite somente configurar o autenticador. Após o revisor confirmar o TOTP, o operador confere a titularidade e associa o UUID do fator verificado da mesma conta na coluna factor. Nenhuma elevação usa o nome ou e-mail público do site. Remover a autorização revoga o acesso na próxima consulta. Registrar responsáveis e revisar acessos periodicamente.

Para as cópias locais, ver [RECUPERACAO.md](RECUPERACAO.md).
