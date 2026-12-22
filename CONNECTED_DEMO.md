# Demonstração entre contas

Site: https://levanos.vercel.app/

Em **Demonstração → Entre contas**, pedidos e atualizações são compartilhados pelo Supabase entre usuários autenticados. Corridas, preços, verificação documental, deslocamento e pagamentos continuam sendo acadêmicos.

## Testar na apresentação

1. Abra uma conta **Motorista** em uma aba e uma conta **Passageiro** em outra aba ou dispositivo. O login é isolado por aba e é mantido ao recarregar. Fechar a aba encerra sua persistência local; as viagens e o histórico continuam salvos no Supabase. Após receber esta atualização, recarregue todas as abas antigas antes de testar.
2. No motorista: **Demonstração → Entre contas → Preparar turno**. Envie os documentos fictícios, receba a análise, confirme a selfie e fique disponível. Mantenha o painel aberto.
3. No passageiro: **Demonstração → Entre contas → Planejar viagem**. Valide a identidade fictícia, escolha um exemplo em Natal e confirme.
4. O pedido aparece em **Pedidos e mapa** para motoristas disponíveis cujo filtro corresponde à região. Quem recusa deixa de receber esse pedido; os demais continuam elegíveis. Para demonstrar esse encaminhamento, use duas contas de motorista.
5. O motorista aceita. A conta do passageiro recebe a atualização e mostra o PIN. Envie o PIN ao motorista em **Conversa da viagem**.
6. O motorista simula a chegada, digita o PIN, inicia a corrida, avança o percurso e conclui. As duas contas recebem as atualizações.
7. Consulte **Histórico** ou **Ganhos e histórico**. O repasse Pix é apenas uma simulação, sem transferência real.

**Teste individual** preserva os fluxos anteriores, com participantes fictícios e dados locais. Os dois modos têm históricos separados. O parceiro mantém a gestão de ofertas local, sem alteração nesta etapa.

## Banco e permissões

- Configuração: `supabase/demo/20261202_connected_demo.sql`. Aplicada ao projeto existente em 02/12/2026.
- Validação: `supabase/tests/connected_demo.sql`. Testa os papéis de passageiro, dois motoristas, um motorista não preparado e parceiro, com rollback de todos os registros de teste.
- `leva_profiles`: perfil de participação fixado no primeiro acesso, preparação e disponibilidade. Mudanças de perfil nos metadados do Auth não concedem automaticamente outro papel no banco.
- `leva_rides`: viagens e valores calculados pelo servidor; um pedido ativo por passageiro e uma corrida aceita por motorista.
- `leva_offers`: oferta e recusa individual, sem trocar o motorista da conta.
- `leva_secrets`: PIN, sem leitura direta para clientes. Somente o snapshot do passageiro retorna o PIN.
- `leva_messages`: mensagens dos participantes, sem telefones.
- `leva_withdrawals`: repasses fictícios com saldo calculado e validado no servidor.

RLS permanece ativa em todas as tabelas. Clientes autenticados podem ler apenas os registros permitidos e não têm escrita direta. As funções `leva_join`, `leva_snapshot` e `leva_command` usam a identidade autenticada e validam o papel, a propriedade e a etapa. Preço e propriedade de viagens não são aceitos do cliente.

Atualizações usam Postgres Changes, com sincronização periódica a cada 10 segundos como alternativa. O motorista sinaliza presença a cada 30 segundos enquanto o painel está aberto; a distribuição de novos pedidos considera presença nos últimos 90 segundos.

O modo conectado inicial usa **Essencial** e exemplos predefinidos em Natal. Premissa acadêmica de R$ 2/km + R$ 1 de taxa, comissão demonstrativa de 0% dos fundadores. Não altera o plano de negócios, não cobra assinaturas e não representa uma operação real aprovada.

Novos ambientes: aplique a migração uma única vez pelo SQL Editor ou pelo processo de migrações do Supabase. Não execute novamente a criação das tabelas em um banco já configurado. As únicas credenciais usadas no cliente continuam sendo as variáveis públicas `VITE_SUPABASE_*`.

## Atualização de nome

A migração `2026120301_sync_profile_name.sql` sincroniza alterações de `full_name` do Auth com o nome exibido nas viagens, preservando o perfil de participação e as permissões. Também corrige os nomes dos perfis já existentes. As outras contas recebem o nome atualizado na próxima sincronização do painel.

## Organização do painel

O modo Entre contas abre por padrão. A preparação mostra apenas a próxima etapa; os pedidos destacam trajeto, valor e aceitar/recusar; durante a corrida, os controles mudam conforme chegada, PIN e conclusão. A composição do preço e as opções de pagamento/cancelamento ficam em áreas expansíveis. No celular, use o seletor de tarefas. Explicações completas estão em Como funciona. O Teste individual continua disponível em Mais opções, no topo.

## Meu espaço e navegação atual

O acesso ao Teste individual foi retirado. Passageiros e motoristas usam exclusivamente
o fluxo entre contas; o histórico anterior do teste local não é apagado nem misturado.

No painel, escolha **Meu espaço** para acessar:

- **Ajuda e segurança**: conversa da viagem entre contas, resumo privado para contato,
  chamada e ocorrências simuladas, protocolos e retorno fictício do atendimento.
- **Benefícios**: catálogo explicitamente ilustrativo, condições e favoritos por perfil.
  Não representa ofertas reais dos parceiros cadastrados.
- **Preferências**: aparência clara/escura/do dispositivo, pagamento preferido para
  novas viagens do passageiro e filtro de destino do motorista salvo no Supabase.

Preferências de aparência/pagamento, favoritos e protocolos ficam neste navegador,
separados por conta e perfil. O suporte não envia dados a uma equipe real. Não há
chamada de emergência, VoIP ou compartilhamento por link público. Tarifas e comissões
continuam definidas no servidor; participantes não podem modificá-las.
As instruções anteriores relativas ao modo individual descrevem somente o código legado.


## Complementos de dezembro de 2026

Aplicar `supabase/demo/20261203_complete_journeys.sql` depois das migrações anteriores.
A migração acrescenta benefícios, cupons, protocolos, favoritos, avaliações e identificação do
cancelamento. Toda escrita é validada por `leva_command`; o comando interno anterior não é
acessível ao cliente. Cada participante consulta apenas seus dados; ofertas ativas respeitam
público e validade. O parceiro consulta seus próprios cupons para simular o resgate.

- Parceiro: Demonstração → Cadastrar oferta → público, percentual e validade → Salvar oferta.
- Passageiro/motorista: Demonstração → Meu espaço → Benefícios → Gerar cupom fictício.
- Parceiro: Validar cupom → código informado pelo usuário e valor fictício → Confirmar uso.
- Passageiro/motorista: Meus cupons mostra uso e economia acumulada. Não há compra nem saldo sacável.
- Histórico: detalhes de cancelamento, conversa de cada viagem e avaliação de uma viagem concluída.
- Meu espaço → Ajuda e segurança: protocolos salvos por conta, com retorno de atendimento simulado.

Um cupom por oferta e conta, com resgate único. Pausar impede novas emissões, mas não invalida
cupons já emitidos. Alterar uma oferta não modifica as condições de cupons existentes.
Ofertas locais anteriores ficam disponíveis para revisão antes de publicar na conta; protocolos
antigos continuam em arquivo local. Novos registros usam Supabase. Não há equipe real de suporte.

As ações recebem identificadores de repetição para tolerar perda de resposta. O painel consulta
o estado do servidor antes de repetir e reconcilia solicitação, aceite, cancelamento e conclusão.
Dados complementares atualizam a cada dez segundos; conversas a cada cinco segundos.

Validação: executar `supabase/tests/connected_demo.sql` com o conteúdo de
`supabase/tests/complete_journeys.sql` antes do `rollback` final. As identidades e os registros
fictícios de teste são revertidos. As telas também foram exercitadas em ambiente local com
respostas controladas; isso complementa os testes do banco, não substitui testes reais de rede.

## Exclusão administrativa de contas

Migração `20261204_account_deletion.sql`: excluir pelo Supabase Auth mantém uma identidade
interna anonimizada para preservar viagens e ganhos dos outros participantes. O nome passa
a “Conta excluída”, o turno fecha, viagens abertas são canceladas, mensagens do excluído são
substituídas e protocolos, favoritos e identificadores de repetição próprios são removidos.
Ofertas do parceiro são encerradas e cupons desse negócio deixam de ser válidos. Histórico de
valores fictícios permanece. Contas excluídas não acessam RPCs nem tabelas com JWT antigo.
Isso não constitui apagamento integral de todos os registros históricos da demonstração.
Testes: anexar `supabase/tests/account_deletion.sql` depois dos testes anteriores, antes do
rollback. A validação aplicada usou apenas identidades fictícias dentro de savepoint revertido.

## Isolamento e PIN

Os scripts acadêmicos ficam em `supabase/demo`, fora das migrações públicas.
Para um banco de teste novo, aplique os arquivos em ordem alfabética. Em banco
já atualizado até 20261204, confirme o histórico e aplique em sequência
`20261209_boarding.sql` e `20261210_boarding_response.sql`. Não reaplique os
scripts antigos. A sincronização de nomes recebeu o prefixo 2026120301.

O quinto PIN incorreto bloqueia o início por cinco minutos por viagem.
O comando interno preserva o contador. A API responde HTTP 409 com código P0001 para PIN incorreto.
A interface trata esse resultado como recusa. Não use esta demonstração
para aprovar condutores ou movimentar dinheiro.
