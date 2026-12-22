# Leva Nós

Projeto acadêmico de mobilidade, publicado na Vercel. Usa React 19, TypeScript,
Vite 8, Tailwind CSS 4 e Supabase Auth.

## Desenvolvimento e validação

- Instale as dependências com `pnpm install --frozen-lockfile`.
- Copie `.env.example` para `.env.local` e configure as variáveis públicas do Supabase.
- Execute `pnpm dev` para iniciar o servidor na porta 8443; `PORT` permite alterá-la.
- Execute `pnpm build` e `pnpm exec tsc --noEmit` antes de publicar mudanças.
- Execute `pnpm preview` para conferir a compilação localmente.
- A publicação usa GitHub e Vercel. Não há dependência do Figma Make.

## Arquivos principais

- `src/App.tsx`: página inicial, navegação e estimativas em Natal/RN.
- `src/components/AuthDialog.tsx`: contas, login, recuperação de senha e acesso à demonstração.
- `src/components/OperationalDemo.tsx` e `.css`: cenários fictícios de passageiro, motorista e parceiro.
- `src/lib/supabase.ts`: cliente de autenticação.
- `src/index.css`: estilos globais, incluindo Tailwind CSS 4.
- `index.html`: título, idioma e metadados do site.
- `public/`: ícone e arquivos estáticos.
- `AUTH_SETUP.md`: instruções de configuração da autenticação.

## Cuidados ao editar

Preserve os fluxos existentes, a identidade visual e o suporte ao celular.
Simular viagens e acessar a demonstração exigem uma conta autenticada.
O login é isolado por aba: preserve sessionStorage e os canais de autenticação separados
em src/lib/tabAuthStorage.ts. Realtime do banco continua conectando contas diferentes.
Execute node --test src/lib/tabAuthStorage.test.mjs ao alterar a autenticação.
As viagens e os pagamentos são fictícios. O painel usa Supabase com RLS e comandos
validados no servidor. O acesso ao Teste individual foi retirado; seus arquivos legados
não fazem parte do fluxo publicado. Veja CONNECTED_DEMO.md.
O perfil do cadastro define exclusivamente o painel: não oferecer troca entre passageiro,
motorista e parceiro. Universidade tem espaço institucional, sem fallback de passageiro.
Preserve os cálculos em `src/components/demoScenario.ts` e as permissões do servidor.
Mensagens e etapas são compartilhadas apenas entre os participantes da viagem.
Meu espaço reúne ajuda e segurança, benefícios fictícios e preferências. Protocolos,
favoritos, ofertas, cupons e avaliações ficam no Supabase com RLS. Aparência fica no navegador.
Ofertas antigas e protocolos locais são preservados para consulta; ofertas podem ser revisadas
como novos cadastros. Cupons emitidos mantêm suas condições e só podem ser usados uma vez. Não oferecer
edição de tarifa, comissão ou controles administrativos a passageiros e motoristas.
O convite de cadastro/login em `#cadastro` só aparece para visitantes deslogados.
Execute também `node --test src/components/demoScenario.test.mjs` ao alterar esses fluxos.
Use somente chaves públicas nas variáveis `VITE_*`; não versionar `.env.local` ou senhas.
Não altere o PDF do plano de negócios sem um pedido específico.

Os estilos usam Tailwind CSS 4 sem `tailwind.config`. Mantenha os `@import` no início
do CSS e considere a precedência das regras globais sobre as camadas do Tailwind.
