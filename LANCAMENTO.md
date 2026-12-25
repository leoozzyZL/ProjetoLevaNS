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

## Núcleo de corridas comerciais

A migração `20261213_rides.sql` é exclusiva do projeto de lançamento. O serviço nasce fechado em `leva_private.ride_gate`, independentemente da lista de interesse. Não há comando público para abrir o serviço, conceder elegibilidade, publicar ofertas ou emitir preços. A aprovação de pré-cadastro não habilita motoristas.

- Cabe ao futuro serviço de operação validar identidade, condutor, veículo e cobertura, registrar uma única modalidade em `ride_members`, emitir cotações imutáveis de prazo limitado em `ride_quotes` e direcionar ofertas em `ride_offers`. Preço, taxa e comissão usam centavos de real. O passageiro paga tarifa mais taxa. O ganho previsto do motorista é a tarifa menos a comissão. Os dados dos testes não definem preços comerciais.
- `natal_trip(action_name, target_id, operation_id, boarding_code)` usa a identidade da sessão. O alvo de request é a cotação. Para accept, decline, arrive, start, finish e cancel, é a corrida. O cliente deve gerar um UUID por ação, guardar o identificador antes de enviar e reutilizá-lo em toda repetição da mesma ação, inclusive após perder a conexão. Uma tentativa com PIN corrigido é outra ação. Nunca guardar o código no histórico local.
- Uma repetição devolve o recibo original, possivelmente anterior ao estado atual. Consultar `natal_current_trip()` depois de qualquer reconexão. Somente os participantes recebem o trajeto ativo. `natal_driver_offers()` mostra no máximo 20 ofertas elegíveis. Recusar remove a oferta do motorista, sem cancelar para os demais.
- Sequência normal: requested, accepted, arrived, underway, completed. O passageiro recebe o PIN de seis dígitos na chegada. O resultado invalid_pin não inicia a viagem. Cinco erros bloqueiam por cinco minutos. Cancelamento comum somente antes de underway. Abrir um fluxo de incidentes antes do piloto. A pausa impede novos pedidos e aceites, preservando o encerramento dos que já estão em andamento.
- As chaves estrangeiras preservam os registros de viagem e podem impedir remoção direta de participantes com histórico. Antes da operação, definir anonimização, retenção e processo de exclusão, expiração de pedidos sem motorista, despacho, tratamento de paradas, suporte e conciliação. Não há autorização ou captura de dinheiro neste módulo.
- Os testes de concorrência usam PostgreSQL descartável no GitHub. Nunca executar as fixtures contra um banco de clientes.

## Controle financeiro fechado

- A conclusão pelo servidor cria uma única conta por corrida em centavos de real. O cancelamento não gera cobrança. A RPC autenticada `natal_statement()` traz as últimas 50 contas do participante com valores por perfil. Os estados são unpaid, pending_confirmation, paid e refunded. Ganho confirmado não representa saldo disponível para saque.
- A chave de abertura `payment_gate` começa desligada. Nenhum cliente ou função pública pode disparar pagamentos. Só em testes isolados, reservar com `leva_private.reserve_charge` e confirmar a transação antes de enviar. Usar a chave retornada como chave de idempotência no provedor. Uma resposta com dispatch falso nunca autoriza novo envio. Em caso de interrupção ou dúvida, consultar o provedor pela mesma referência e reconciliar.
- A futura integração deve validar assinatura, conta recebedora, ambiente, estado final e vínculo da referência antes de chamar `leva_private.record_payment` em servidor restrito. A função registra uma captura e no máximo um estorno integral pelo identificador da cobrança original. Confirmações continuam possíveis durante uma pausa. Reprocessar estornos fora de ordem após conciliar a captura. Investigar referências conflitantes, valores divergentes e duplicidades externas.
- Antes de abrir, contratar e testar o provedor em sandbox, definir tratamento de recusas, expiração, estornos parciais, contestações, taxas do provedor e repasses, implantar conciliação e alertas. Nenhuma transferência, cobrança ou devolução externa é executada pelo SQL.

## Permissões das funções de lançamento

As oito entradas públicas usam os privilégios de quem faz a chamada. Visitantes só consultam `natal_launch_status()`. As sete operações adicionais exigem sessão ativa e aplicam as regras de cada conta. O perfil técnico `service_role` não recebe execução dessas rotinas.

Mantenha `leva_private` fora dos esquemas expostos pela Data API. Os corpos SQL com RETURN vinculam as funções internas durante a migração. Os perfis recebem EXECUTE apenas para os corpos necessários, sem USAGE no esquema privado. Não conceder USAGE para resolver falhas de acesso. Verificar a matriz de permissões antes e depois da restauração com `supabase/tests/rpc_permissions.sql` no ambiente descartável.

## Auditoria e monitoramento do pré-lançamento

A equipe autorizada pode consultar `select leva_private.operation_health();` no SQL Editor. Para uma checagem com código de saída, use `psql -X -w -v ON_ERROR_STOP=1 -f scripts/check-operations.sql` com PGSERVICE protegido. O teste no GitHub usa somente o banco descartável. Nenhuma notificação externa ou consulta periódica ao banco comercial está habilitada.

- Enquanto o lançamento estiver fechado, investigar qualquer abertura ou ausência de uma das três chaves. Revisar esse critério antes de abrir o serviço.
- Verificar cinco erros de PIN em 15 minutos ou qualquer bloqueio ativo. Não solicitar o PIN do passageiro. Investigar pedidos sem resposta há 10 minutos sem cancelar automaticamente.
- Contas ausentes após a conclusão e reservas sem confirmação há 15 minutos exigem conciliação. Manter o envio suspenso e não repetir cobranças.
- Nos logs do PostgreSQL, filtrar por `leva_failure` para falhas de lista, análises e comandos de corrida. O marcador traz a operação e o SQLSTATE. `42501` indica acesso negado, `PT429` indica limite e `P0001` inclui recusas por regra de negócio. `leva_limit` indica a operação limitada. Não exportar logs completos com informações do servidor.

Os limites iniciais por conta em janelas de um minuto são três entradas na lista, cinco novos recibos de solicitação de corrida, 30 recusas e 30 decisões de análise. Somente gravações confirmadas contam. Saída da lista, cancelamento e encerramento de viagens permanecem livres. Leituras, tentativas revertidas e ataques distribuídos ainda exigem proteção na entrada da API.

O histórico privado `leva_private.action_log` guarda horário, identificadores internos, login técnico, área e evento. Ações diretas de banco podem ter ator nulo e login compartilhado. Para corridas, consultar também `ride_events`. O histórico bloqueia alterações ordinárias, mas administradores do banco podem alterar sua proteção. Antes de abrir, definir retenção, descarte controlado, acesso individual dos operadores e destino dos alertas.

## Alertas e revisão de registros

Use `select leva_private.launch_alerts();` com credencial de operador. A rotina retorna contagens e indicadores. Acesso negado, ausência de resposta ou resultado incompleto exigem investigação. A consulta cobre o banco comercial. Ela não verifica disponibilidade da interface ou entrega de e-mails.

- Investigar imediatamente se `alert` for verdadeiro. Além dos critérios anteriores, o relatório detecta a falta de um dos quatro limites compartilhados, cinco falhas de PIN e limites coletivos atingidos nos últimos 65 minutos.
- Na janela de um minuto, todas as contas juntas podem efetuar até 60 entradas na lista, 120 novos recibos de pedido, 240 recusas e 90 decisões. Valores iniciais para o pré-lançamento, sujeitos a testes de carga e ajuste. Ao atingir um limite, só essa operação fica bloqueada até a renovação. Os demais limites individuais continuam valendo.
- Esta proteção atua na gravação. Solicitações HTTP, consultas, autenticação e erros revertidos ainda consomem recursos. Verificar picos nos logs da API e do Auth antes de abrir o serviço. Evitar bloquear redes compartilhadas sem validar o tráfego.
- `review_30d` conta registros de auditoria com 720 horas ou mais, inclusive. Revisar finalidade, necessidade, incidentes em aberto e cópias antes de determinar o prazo de descarte. Nenhuma exclusão, anonimização ou exportação automática. O período de revisão não altera a retenção de registros financeiros, logs do provedor ou backups.
- O alerta local do chat depende do aplicativo aberto, da máquina disponível e da conexão com o Supabase. Para operação contínua, validar um monitor independente e testar o recebimento com um incidente controlado antes do lançamento.

## Verificação, Pix e localização

O pré-cadastro de motorista só permite avançar para revisão. Para receber ofertas, aceitar, chegar e iniciar, a conta precisa de cadastro operacional ativo, pré-cadastro aprovado e verificações vigentes de identidade, CNH e veículo. Apenas um processo interno autorizado pode alimentar `leva_private.driver_checks`. A referência UUID deve identificar uma verificação independente. Não inserir números de documentos, fotos ou segredos. Uma revogação preserva a possibilidade de cancelar ou finalizar a corrida em andamento. A tabela registra a decisão do verificador e não consulta órgãos oficiais.

Os adaptadores em `server/sandbox.mjs` não fazem parte do navegador. Para testes locais sem conta, executar `pnpm test`. Os testes usam respostas simuladas. Para homologação externa, usar ambientes e credenciais de teste separados e injetar a chave no servidor. Não usar variáveis VITE, o banco comercial, documentos reais ou mídias pessoais.

- Didit cria sessões de cenário predefinido com referência fictícia e devolve o identificador. O retorno não aprova motoristas. A verificação de CNH válida, veículo e resultado final ainda exige integração específica.
- Asaas utiliza cliente de teste, reserva do banco descartável, Pix e consulta de pagamento pela API. Usar sandboxStore com um pool PostgreSQL exclusivo de teste em modo autocommit. Uma resposta incerta requer conciliação pela referência antes de qualquer nova emissão. O adaptador não faz saques, reembolsos, repasses ou cobranças comerciais. Antes da operação, tratar eventos assinados, estornos, contestação e recuperação de IDs ausentes.

A RPC `natal_tracking` atende somente os participantes de uma viagem aceita, na chegada ou em andamento. A página consulta o estado a cada 30 segundos sem viagem e cerca de cinco segundos durante o trajeto. O condutor inicia o GPS por ação explícita, com a página visível. Um novo compartilhamento invalida o anterior. O servidor mantém apenas o último ponto e deixa de exibi-lo em 30 segundos. A interrupção confirmada, revogação do parecer ou fim da corrida remove a posição. Em queda de rede o registro pode permanecer no banco até o encerramento. O mapa externo é carregado por opção do passageiro. O GPS informado pelo navegador não comprova identidade, localização física ou ausência de fraude. Não há rastreamento em segundo plano.

## Ensaio de Pix com o Asaas Sandbox

Execute `pnpm pix:sandbox` na máquina do operador e abra a URL temporária impressa no terminal. O servidor aceita apenas conexões locais e encerra após 30 minutos. Use exclusivamente uma chave do Sandbox no formulário. Não cole chaves em comandos, mensagens, arquivos de configuração do navegador ou variáveis VITE. Não rode duas instâncias simultâneas.

O ensaio usa o cliente fictício **Passageiro Teste Leva Nos** e exige conferência das notificações. A página emite uma cobrança Pix de R$ 13,34, consulta a imagem e o código, solicita a confirmação de teste ao Asaas e confere o status pela API. Não escaneie o código em um banco real. O teste verifica a contabilização fictícia de R$ 11,89 para o motorista e R$ 1,45 para a plataforma. A segunda consulta deve manter um único lançamento. Não há repasse ou movimentação real.

O PostgreSQL local PGlite em `~/.local/state/leva-nos/pix-sandbox` guarda a reserva e o histórico dessa única corrida sintética. Mantenha a pasta fora do Git e preserve-a durante a conciliação. Repetir a operação consulta a mesma referência. Se houver falha após a reserva, investigue a cobrança no painel antes de qualquer nova emissão. Em caso de confirmação pendente, use a opção de confirmar pagamento na própria cobrança Sandbox e consulte novamente. A chave não é gravada no banco. O formulário não fica disponível na Vercel e o teste não usa o Supabase comercial.

Para testar sem credenciais, execute `pnpm test`. A suíte utiliza respostas simuladas do provedor, inclusive perda de resposta após confirmação. A homologação externa ainda depende da chave e das permissões da conta de teste. A confirmação automática usada aqui é exclusiva do Sandbox e não deve ser chamada em produção.

O cliente precisa ter CPF ou CNPJ de exemplo cadastrado no Sandbox. O servidor verifica a presença do campo antes de reservar a emissão. Se os logs do Asaas comprovarem uma rejeição por falta de documento (HTTP 400), o operador pode marcar a referência rejeitada em `public.drill_ready.rejected_reference` junto com o ID do cliente em `rejected_customer` no banco local, após conferir a ausência da cobrança. A autorização vale uma vez, exige uma consulta vazia e completa no Asaas e é consumida antes do envio. Nunca marque uma tentativa com resultado incerto, inclusive timeout ou erro 5xx.

## Checkout do passageiro no Sandbox

A prévia usa uma cobrança sintética independente de R$ 13,34. A reserva do ensaio local já pago não é reutilizada. Não integrar este registro ao saldo comercial. A migração 20261223_pix_sandbox cria uma única linha de teste a ser preparada pelo operador com o cliente fictício do Asaas. Somente um convite administrativo autorizado em leva_private.pix_invitation antes do vencimento vincula a conta. A transação é revertida se o Auth não registrar o convite. O acesso direto por anon e authenticated continua negado, inclusive por RLS sem políticas de cliente.

Publicar a função pix-sandbox com verificação JWT no gateway desligada porque o Asaas usa um token próprio. A função verifica a sessão de passageiro pelo Auth e compara a conta vinculada. Configurar somente nos segredos das Edge Functions ASAAS_SANDBOX_KEY e ASAAS_WEBHOOK_TOKEN (distinto da chave, aleatório, mínimo 32 caracteres). No Asaas Sandbox cadastrar PAYMENT_RECEIVED com o mesmo token em https://<projeto>.supabase.co/functions/v1/pix-sandbox/webhook. Não usar no ambiente comercial.

Entrar com a conta convidada e definir a senha. Gerar o QR, confirmar o pagamento fictício pelo painel do Sandbox e verificar a atualização para recebido. A consulta automática dura três minutos. O botão Atualizar situação consulta o registro local do webhook, sem autorizar pagamentos. Se a emissão ficar incerta, recuperar pela referência e revisar os logs do Asaas. Nunca limpar a reserva para repetir. Em caso de falha do webhook, conferir as credenciais e reenviar o evento no Asaas. O estado recebido só é gravado uma vez após consulta autenticada à cobrança e validação do valor, cliente, referência e ID. Sem estornos, saque ou baixa comercial.

### Pix por corrida

A migração 20261224_pix_trips substitui o checkout único por registros individuais de teste. O recibo inicial é preservado. Para a conta convidada, ao concluir uma corrida com cotação sandbox-v1, o banco copia a tarifa e a taxa da fatura e soma em centavos. A função nunca aceita o preço do navegador. A tabela não lança dinheiro no extrato comercial. O script opcional scripts/pix-test-trips.sql prepara dois exemplos independentes sem iniciar corridas, abrir cadastros ou emitir cobranças. Os exemplos usam distâncias ilustrativas, R$ 2 por km e taxa de R$ 1.

No Sandbox, cancelar exclui somente o Pix pendente, sem cancelar a corrida concluída. O estorno integral exige recebimento prévio e pode precisar de aprovação no Asaas. Só REFUNDED encerra a devolução. A tela consulta o andamento por até três minutos e ao retomar a aba, com consulta manual disponível. PAYMENT_RECEIVED confirma o Pix pelo webhook. A função também aceita PAYMENT_DELETED e PAYMENT_REFUNDED se inscritos. Em caso de resposta incerta, confira o painel e a referência antes de intervir. Não reemita ou repita uma devolução sem conciliação. O botão de simular pagamento usa exclusivamente a API de homologação.

### Carteira do motorista no Sandbox

A migração 20261225_pix_wallet mantém a carteira separada do extrato comercial. Convites administrativos com driver=true em leva_private.pix_invitation vinculam a conta a uma carteira de teste, sem aprovar o motorista para operação. Somente novas faturas sandbox-v1 com motorista vinculado geram uma divisão. Os exemplos anteriores sem condutor continuam sem crédito. Os ganhos usam tarifa menos a comissão congelada. A taxa de serviço do passageiro fica fora do saldo.

A RPC natal_pix_wallet valida a sessão e não aceita identificador de motorista. A confirmação do pagamento registra um crédito único. Durante a devolução o ganho fica retido. No estorno integral é lançado o inverso do crédito original. Um saldo devedor após repasse aparece como ajuste a compensar com ganhos futuros. A interface exibe os últimos 40 lançamentos. Cada pedido de repasse integral tem um identificador único e exige o saldo mostrado. Uma alteração no saldo invalida o pedido. O repasse é uma simulação contábil interna, sem envio para uma chave Pix, tarifa bancária, integração de transferência ou movimentação comercial.

### Corrida entre contas convidadas no Sandbox

Aplique 20261226_pix_journey depois da carteira Pix. A prévia identifica o papel pela associação no servidor a pix_sandbox ou pix_wallets. A RPC natal_pix_journey não recebe valores nem identificadores de outra conta. Os pedidos ficam em leva_private.pix_journeys e não alteram ride_gate, payment_gate, a aprovação de condutores nem o livro comercial.

1. Abra as contas convidadas em abas separadas. Em Minha viagem, selecione um dos dois trajetos ilustrativos de Natal e solicite. A tarifa de teste é R$ 2/km mais R$ 1 de serviço e a comissão é 3% da tarifa, arredondada em centavos.
2. Em Pedidos de corrida, aceite e registre a chegada. O PIN de seis dígitos aparece apenas ao passageiro. Cinco erros bloqueiam o embarque e exigem cancelamento. É possível cancelar antes da partida. Recusar encerra esta oferta sem reenviá-la ao mesmo motorista. Uma oferta sem resposta expira em dez minutos.
3. Inicie com o PIN e conclua. A conclusão cria o checkout e a divisão na mesma transação. Gere o Pix no painel do passageiro e use Simular pagamento no Asaas. Nunca pague pelo banco. Um Pix em aberto desta jornada bloqueia novo pedido. Cancelar o Pix encerra a simulação sem creditar o motorista.
4. Aguarde o webhook e confira o extrato em Ganhos e repasses. Para UFRN → Midway, espere total de R$ 11,20 e crédito de R$ 9,89. O repasse integral é apenas um lançamento interno. O total de repasses exibido inclui ensaios anteriores.

O pareamento usa uma carteira de teste disponível, sem geolocalização ou confirmação de presença. Os trajetos, distâncias e tempos são exemplos. Não habilitar em produção. Para repetir testes locais sem acessar o Asaas, execute node --test server/pix-journey.test.mjs.

### Disponibilidade e GPS no Sandbox

A partir de 20261227_pix_tracking, o motorista escolhe Lagoa Nova ou Tirol e toca em **Ficar disponível** antes da solicitação. A oferta consome a disponibilidade. Sem pedido, a janela termina após 15 minutos e pode ser encerrada manualmente. O servidor prefere a região de embarque e depois a janela mais antiga. A escolha é declarada pelo motorista, sem GPS prévio e sem estimar a distância real. Depois de uma recusa, só um novo pedido e uma nova disponibilidade permitem outra oferta à mesma conta.

Para testar o mapa, use duas janelas visíveis ou dois dispositivos em contexto seguro. Aceite uma corrida e, se desejar, use **Compartilhar localização** na tela do motorista. Mesmo no Sandbox, o navegador solicita a posição real. Mantenha a janela visível. A coleta é interrompida ao ocultar a página. Na conta do passageiro, use **Ver motorista no mapa** após receber uma posição. Ao abrir o mapa, o OpenStreetMap recebe a região consultada e o IP. Os controles comerciais permanecem independentes.

O teste usa apenas a última amostra, com precisão de até 200 m, consultas a cada cinco segundos e validade de exibição de 30 segundos. Uma interrupção sem rede pode deixar a última amostra armazenada sem exibição até o encerramento da corrida. Parar com conexão, cancelar ou concluir remove o ponto. A autorização de publicação dura no máximo duas horas. A simulação de banco usa coordenadas fictícias. Antes de um piloto externo, testar GPS físico, perda de sinal e permissões em dispositivos separados.

### Rota de aproximação e chegada no mapa

Na prévia protegida, o motorista ativa o GPS após o aceite. Em **Ver minha rota** ou **Ver motorista no mapa**, a linha azul indica a rota de carro até o embarque escolhido. Depois do PIN, o ponto verde passa a indicar o destino. Os pontos são referências públicas fixas da UFRN, do Midway e da Praia dos Artistas. A posição exata do passageiro não é coletada. O cálculo não modifica a tarifa ou o repasse.

Ao abrir o mapa, o navegador consulta o OpenStreetMap e, para a rota do Sandbox, o serviço público de demonstração do OSRM. O OSRM recebe o IP, a origem arredondada a três casas decimais e o ponto público de chegada. A aproximação ainda pode identificar a região do motorista. Não usar este serviço de demonstração em operação comercial. Validar privacidade, capacidade e disponibilidade do provedor antes do piloto.

A distância restante usa a projeção da posição sobre a rota. A previsão em horário de Natal usa a fração restante do tempo estimado pelo roteador, sem trânsito ao vivo. A rota pode ser consultada de novo após 30 segundos se o motorista se afastou pelo menos 40 m da última origem consultada. Desvios acima de 160 m suspendem a previsão enquanto o mapa aguarda recálculo. Em até 80 m do ponto, a interface mostra a proximidade em linha reta. Com margem de erro acima de 100 m, a previsão fica indisponível. Sem posição recente por 30 segundos o mapa é retirado. A suavização não extrapola a última leitura e respeita a preferência de redução de movimento.

Para validar, mantenha o GPS do motorista ativo somente no celular, com a tela visível. Confira atualizações na outra conta, alterne as etapas de embarque e verifique a troca para o destino. A ativação do GPS e a abertura do mapa são opcionais. Faça a interação com o veículo parado.

### Recuperação de conexão durante a corrida

O painel consulta a situação da corrida a cada cinco segundos enquanto a aba está visível. Se já existe uma consulta em andamento, o próximo ciclo aguarda. Um comando do usuário pode substituir uma consulta, e o painel não envia dois comandos simultâneos. O prazo de cada requisição é de 15 segundos. Ao retomar a aba ou recuperar a rede, o painel consulta o servidor sem reenviar comandos.

Se faltar a resposta de um comando, a tela bloqueia as ações da corrida até consultar a situação atual. A última consulta é indicada no horário de Natal. Uma nova tentativa manual do mesmo pedido na mesma tela reutiliza o identificador enquanto o resultado estiver incerto. O identificador em memória não sobrevive ao recarregamento. Permanecem as validações de duplicidade no servidor.

Para testar no Sandbox, interrompa a rede do navegador durante uma consulta, confirme o aviso e restabeleça a conexão. Confira a etapa nos dois dispositivos. Ao recusar, cancelar ou concluir, dispensar a confirmação deve preservar a corrida. Esses controles se aplicam ao painel da corrida. O GPS e as operações financeiras têm sincronização própria.

### Conversas entre passageiro e motorista no Sandbox

Ao aceitar o pedido, os dois perfis recebem **Conversar com o motorista** ou **Conversar com o passageiro**. Uma frase rápida preenche o campo para revisão. Somente **Enviar mensagem** transmite o texto. O contador de não lidas é local à tela aberta e reinicia ao recarregar. O chat aplica a mensagem completa do Supabase Realtime diretamente, inclusive se a aba em segundo plano continuar recebendo eventos. Ao retornar à aba, reconectar ou detectar lacunas, consulta a sequência faltante. A verificação periódica na aba visível ocorre a cada 15 segundos com o canal conectado ou a cada 3 segundos enquanto desconectado. O sistema do celular pode suspender abas em segundo plano. Os horários seguem Natal.

A conta autenticada só lê as mensagens das corridas em que participa. A função de envio identifica o perfil, confere a etapa sob bloqueio e rejeita repetições com conteúdo diferente para o mesmo identificador. O navegador não pode inserir, editar ou apagar diretamente. O envio termina com a conclusão ou cancelamento. O **Histórico de conversas** oferece as últimas 20 corridas encerradas com mensagens, em modo de leitura. Esse limite de exibição não apaga mensagens. Não há expurgo agendado. Definir a política de retenção antes do uso comercial.

Limites do teste por corrida: 400 caracteres por mensagem, até 15 envios por participante por minuto e 200 mensagens ao todo. O texto com seis ou mais algarismos de 0 a 9 é recusado para reduzir o compartilhamento acidental de PIN ou telefone. O filtro não identifica todos os dados pessoais. Use apenas conteúdo fictício.

Para testar, entre com as duas contas convidadas, solicite e aceite uma corrida. Envie uma frase rápida, responda na outra conta e confira o recebimento sem recarregar. Reabra a página, confira a conversa e, ao terminar a corrida de teste, confira o histórico nas duas contas. A validação isolada roda com `node --test server/pix-chat.test.mjs`.
