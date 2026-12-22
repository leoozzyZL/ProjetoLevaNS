# Ativar contas e recuperação de senha

O site usa Supabase Auth para cadastro por e-mail e senha, login, redefinição de senha e sessão. Nenhuma senha é salva no código ou no navegador como dado próprio do app.

## Pré-lançamento

Configure somente `VITE_LAUNCH_SUPABASE_URL` e `VITE_LAUNCH_SUPABASE_PUBLISHABLE_KEY`
para o banco público, além do responsável e contato descritos em [LANCAMENTO.md](LANCAMENTO.md).
Sem essas credenciais a página permanece informativa. A compilação verifica a função
`natal_launch_status` sem consultar usuários. Use `pnpm build` na Vercel.

## Configuração da demonstração

1. Crie um projeto Supabase e habilite o provedor **Email** em Authentication → Sign In / Providers.
2. Em Authentication → URL Configuration, defina `https://levanos.vercel.app` como Site URL e permita os endereços de desenvolvimento e produção, incluindo `http://localhost:8443/**`, `http://localhost:5173/**` e `https://levanos.vercel.app/**`.
3. Copie `.env.example` para `.env.local` e preencha `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` com a URL e a chave pública do projeto. Projetos antigos podem usar `VITE_SUPABASE_ANON_KEY`.
4. Cadastre essas mesmas variáveis no projeto Vercel e faça um novo deploy.

Use somente a chave pública `anon`/`publishable` no cliente. Nunca coloque `service_role` ou outra chave secreta em variáveis `VITE_*`.

O cadastro guarda nome, perfil e interesses nos metadados da conta. O link de recuperação volta para `/?auth=update-password`. O Supabase precisa permitir esse destino e ter um serviço de e-mail habilitado; para uso público, configure SMTP próprio, pois o envio padrão tem limite baixo.

Referências: [Configuração de URLs de redirecionamento](https://supabase.com/docs/guides/auth/redirect-urls) e [Autenticação por senha e recuperação](https://supabase.com/docs/guides/auth/passwords).


## Demonstração entre contas

Pedidos, chat e atualizações entre passageiro e motorista usam as tabelas e funções descritas em [CONNECTED_DEMO.md](./CONNECTED_DEMO.md). O projeto atual já recebeu a migração. O teste individual e a gestão de ofertas dos parceiros continuam separados, com dados locais.


## Sessões independentes por aba

O cliente usa `sessionStorage` e um canal de autenticação exclusivo por página. Isso permite uma conta de motorista e outra de passageiro em abas do mesmo navegador. Recarregar preserva o login da aba; sair afeta somente sua sessão. A primeira atualização migra o login compartilhado antigo para a aba aberta e remove a cópia antiga do `localStorage`. Recarregue todas as abas antigas após publicar a alteração. Fechar uma aba encerra a persistência local, mas não remove a conta ou os dados no Supabase.

## Segurança do pré-lançamento

A tela de nova senha depende do evento PASSWORD_RECOVERY da biblioteca nesta aba. A URL isolada não habilita o formulário. Se o link não for validado, solicite outro. A validação do evento controla a interface, e o servidor continua responsável pela autorização.

Em Minha conta, use Acesso e segurança e confirme Encerrar outras sessões para manter a sessão atual. Outra aba com a mesma sessão duplicada não constitui uma sessão independente. Sair da conta continua atuando sobre a sessão atual. Em caso de falha de conexão, confira o resultado antes de repetir a operação.
