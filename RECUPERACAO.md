# Recuperação do pré-lançamento

A rotina está desligada. Não há agendamento, upload ou descarte automático. O script é um complemento à recuperação do Supabase, não uma cópia completa. A demonstração usa outro banco.

## O que é preservado

Uma única transação de leitura do pg_dump exporta as linhas da lista, dos candidatos e das análises, inclusive decisões e identificadores. Não copia e-mails do Auth, credenciais, sessões, fatores MFA, permissões de revisores, configuração de abertura nem arquivos de Storage. É obrigatório ter um procedimento independente para recuperar o Auth com os mesmos identificadores. A configuração inicial da lista é fechada.

## Antes de ligar

1. Escolher armazenamento privado, responsável pela recuperação, prazo de retenção e cópia externa. Validar com o operador como cumprir solicitações de exclusão também nas restaurações.
2. Usar PostgreSQL 17 ou compatível e GnuPG. Configurar PGSERVICE para o banco correto com TLS verificado, senha fora do Git e acesso limitado à leitura das tabelas exportadas. Confirmar acesso a todas as linhas apesar de RLS. Não alterar políticas públicas para realizar cópias.
3. Importar somente a chave pública de recuperação. Verificar sua impressão digital por um canal independente. A chave privada deve permanecer separada. Preparar uma pasta local de modo 700, sem sincronização automática, fora do projeto.
4. Após aprovação, definir BACKUP_DIR, BACKUP_RECIPIENT (40 caracteres hexadecimais) e PGSERVICE no ambiente protegido do operador. Executar `bash scripts/backup-launch.sh --local-encrypted`. O script gera somente o arquivo .dump.gpg e falha se a exportação ou a criptografia falhar.
5. Em máquina de recuperação isolada, restaurar o Auth, aplicar as migrações e manter a lista pausada. Usar uma base vazia para os dados da aplicação. Primeiro validar o arquivo inteiro com `gpg --decrypt arquivo.dump.gpg > /dev/null` e interromper se houver erro. Usar uma cópia protegida contra substituição e confirmar a procedência por um canal independente. Verificar o conteúdo com `gpg --decrypt arquivo.dump.gpg | pg_restore --list`. Para restaurar, usar `gpg --decrypt arquivo.dump.gpg | pg_restore --single-transaction --exit-on-error --data-only -d BASE_ISOLADA`, com pipefail ativo. Reconciliar contagens, exclusões e referências. Reautorizar revisores apenas após verificação humana.
6. Validar o funcionamento com contas controladas antes de abrir. O teste do GitHub utiliza apenas dados e chave temporários. Nunca executar scripts/test-backup.sh em infraestrutura real.

## Viagens

Após a migração de corridas, o arquivo local também inclui participantes, cotações, corridas e eventos. Os endereços são dados pessoais. A rotina continua desligada. Não inclui os PINs, as ofertas transitórias ou a autorização de abertura. Nunca reativar viagens automaticamente após uma restauração. Manter o serviço fechado, revisar a elegibilidade dos participantes e reconciliar cada atendimento pendente por um procedimento de suporte antes da retomada. Não apagar o histórico para liberar uma nova corrida.

## Financeiro

A seleção de tabelas inclui contas por corrida, reservas, lançamentos e recibos de eventos. A permissão de cobrar fica fora da cópia. Restaurar em base vazia com pagamentos bloqueados. Conferir os lançamentos e conciliar com o provedor inclusive o período após a cópia. Uma reserva ausente na cópia não prova que a cobrança não ocorreu. Nunca reenviar automaticamente.

A rotina de cópia inclui o histórico de auditoria e exclui contadores temporários de uso. A restauração em base vazia preserva os identificadores históricos e pode gerar registros adicionais das próprias inserções. Conferir os registros originais por identificador. O teste de recuperação reinicializa apenas dados sintéticos em CI. Não executar essa limpeza no banco comercial.

## Ensaio e continuidade

O GitHub cria o destino antes de inserir os dados de exemplo na origem. O teste rejeita um arquivo truncado, tenta restaurar sem a identidade de um motorista e exige reversão completa. Após incluir as duas identidades sintéticas, verifica uma viagem cancelada, uma concluída, a divisão em centavos, uma cobrança estornada e a repetição dos dois eventos. Nenhuma chamada a um provedor de pagamento é realizada.

1. Em incidente, registrar horário e última operação confirmada. Pausar novas inscrições, pedidos, aceites e envio de cobranças se o banco estiver disponível. Preservar suporte para viagens em andamento. Evitar novas gravações até identificar a base correta.
2. Se o problema estiver no aplicativo, voltar à última implantação validada compatível com o esquema. Não desfazer migrações automaticamente. Em indisponibilidade de rede, consultar o estado antes de repetir uma operação.
3. Se houver perda de dados, preservar a origem e restaurar em ambiente separado como descrito acima. Em caso de identidade ausente, recuperar o cadastro correto. Não criar contas substitutas nem desativar restrições para forçar a restauração.
4. Com as três aberturas pausadas, executar `psql -X -v ON_ERROR_STOP=1 -f scripts/check-operations.sql`. Conferir acessos, fila, histórico, recibos e extratos contra fontes independentes. Investigar alertas antes da liberação. Não promover a base de teste.
5. Registrar tempo até a recuperação e intervalo desde o último dado recuperável. Os ensaios com dados sintéticos não estabelecem metas reais de recuperação. A abertura requer armazenamento definido, teste independente de recuperação do Auth e decisão do responsável.

Posições, autorizações de GPS e liberações de motoristas ficam fora da exportação. Depois da restauração, manter motoristas bloqueados até revalidar as evidências. Atendimentos interrompidos exigem análise individual.
