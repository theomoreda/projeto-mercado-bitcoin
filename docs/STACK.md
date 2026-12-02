# Stack e justificativas

Este documento responde a pergunta "por que essas ferramentas?". A resposta tem duas camadas, porque a stack não foi inteiramente uma escolha nossa:

1. **O TAP prescreve a stack.** A seção "Stack Tecnológica" do TAP lista: Next.js, React, TypeScript, Privy, viem, PostgreSQL, Solidity, OpenZeppelin, Foundry, Sepolia e RPC gerenciado. O SPEC trata isso como limite (adicionar dependência fora da stack exige aprovação). Para essas peças, o que documentamos é **por que cada uma serve a este problema**.
2. **O TAP deixa lacunas.** ORM, framework de testes, ambiente local do banco, qualidade de código e CI não estão no TAP. Nesses pontos **a escolha e o trade-off são da equipe**.

A coluna "Limite ou custo" registra o que a ferramenta custa ou não resolve. A coluna "Alternativa" diz o que teríamos de aceitar ao trocar; não é uma lista de ferramentas que avaliamos formalmente. Versões exatas ficam no `package.json`, no `package-lock.json` e no `foundry.toml`.

## Prescrito pelo TAP

| Camada | Ferramenta | Por que serve a este projeto | Limite ou custo |
|---|---|---|---|
| App e API | **Next.js 16** (App Router), **React 19**, **TypeScript** (`strict`) | Um só processo serve as telas e as rotas `/api`, sem serviço separado para a demo. Os Route Handlers são finos e delegam para `src/lib`. O TypeScript dá `bigint` nativo, que o projeto usa para todo valor de saldo (RNF-03). | Versões recentes, com APIs diferentes das antigas (ver `AGENTS.md`). Sem worker nem fila: a confirmação avança quando a tela consulta o status. |
| Login e carteira | **Privy** (`@privy-io/react-auth` no navegador, `@privy-io/node` no servidor) | Entrega o que o TAP pede (RF-01, RF-02, RNF-05): login por e-mail e código, sem senha, e carteira embutida, sem seed phrase nem extensão. O servidor valida o token e consulta o endereço da carteira na própria Privy, então a chave do usuário nunca passa pela aplicação. | Dependência de um terceiro (disponibilidade e SDK). Exportar chave e recuperar carteira estão fora do escopo. Alternativa: outro provedor de carteira embutida, com outra API para o login e a assinatura sem pop-up. |
| Cadeia | **viem** | Único cliente de rede, isolado em `chain.ts`. Tipado e com `bigint` nativo, o que casa com a regra de não usar ponto flutuante. Assina as transações da tesouraria, lê recibos, logs, nonces e saldos. | Biblioteca de baixo nível: nonce, retransmissão e cancelamento são código nosso (ver `ARCHITECTURE.md`). |
| Banco | **PostgreSQL 16** | As garantias de saldo vivem no banco, não na aplicação: `UNIQUE(tx_hash)` (RNF-02), `UNIQUE(client_request_id)`, `CHECK (available_cents >= 0)` e transições `UPDATE … WHERE`. Também fornece a transação e o lock consultivo usados para o nonce da tesouraria. | Instância única, sem réplica. Suficiente para uma conta de demonstração. |
| Contrato | **Solidity 0.8.28**, **OpenZeppelin** (`ERC20`, `Ownable`) | O Mock USDC é um ERC-20 de 6 casas com `mint` só do owner, escrito sobre implementações revisadas pela comunidade, sem token escrito do zero. | Só serve a uma testnet: sem valor real. |
| Toolchain do contrato | **Foundry** (`forge`, `anvil`, `cast`) | Teste (inclusive fuzz), deploy (`forge script`) e a cadeia local dos testes de integração (`anvil`) vêm no mesmo conjunto de ferramentas. | Exige instalar o Foundry. Na Sepolia, o deploy precisa de `--gas-estimate-multiplier 750` (ver README). |
| Rede | **Sepolia** e **RPC gerenciado** (ex.: Alchemy) | Testnet pública de Ethereum, com explorador (RF-08) e faucets, sem rodar um nó. | Planos gratuitos limitam `eth_getLogs` (o da Alchemy aceita 10 blocos), o que originou `SCAN_CHUNK_BLOCKS`. A finalização leva cerca de 13 minutos, o que originou `CONFIRMATIONS = 2`. |

## Escolhas da equipe

| Camada | Ferramenta | Por que | Limite ou custo / alternativa |
|---|---|---|---|
| Acesso ao banco | **Drizzle ORM** + **drizzle-kit**, driver **node-postgres** (`pg`) | O esquema fica em TypeScript e as migrações são versionadas em `src/db/migrations`. O SQL continua explícito, o que importa porque as garantias do projeto são `UPDATE … WHERE` condicionados e `CHECK` no banco. | Menos conveniências que um ORM mais abstrato, como Prisma, que esconderia o SQL onde está a garantia. |
| Testes | **Vitest** | Um só executor para os testes unitários (`src/**/*.test.ts`) e de integração (`tests/integration`), com TypeScript e ESM sem configuração extra. | Alternativa: Jest, com mais configuração para ESM e TypeScript. |
| Cadeia nos testes | **Anvil** (parte do Foundry) | Substitui a Sepolia nos testes automatizados: determinístico, rápido, sem credenciais, e permite controlar mineração e saldos. Cada arquivo de teste sobe o seu próprio Anvil. | Não reproduz atrasos nem falhas reais de um RPC. Por isso o roteiro manual em Sepolia continua existindo. |
| Banco local | **Docker Compose** (Postgres 16 alpine, porta 5433) | Um comando sobe o banco igual em qualquer máquina. | Exige Docker. |
| Scripts | **Node ≥ 22**, execução direta de `.ts` (`node scripts/seed.ts`) | Sem `tsx` nem `ts-node`: uma dependência a menos. | Os imports relativos levam a extensão `.ts` explícita. |
| Qualidade | **ESLint** (config do Next), **Prettier**, regra que proíbe `Number`, `parseInt`, `parseFloat` e `Math` nos módulos de saldo | A regra "sem ponto flutuante no saldo" (RNF-03) é verificada pelo linter, não por revisão. | A regra cobre só quatro arquivos (`money`, `ledger`, `transfers`, `reconcile`). |
| Tela | **Playwright** + **axe-core** (`e2e/`) | Testa as telas no navegador sem depender de rede: o login da Privy é trocado por um `MockAuth` (só fora de produção) e as rotas `/api` são simuladas. Também verifica acessibilidade e gera screenshots de 1440×900. | Não exercita Privy, banco nem cadeia reais; esses ficam nos testes de integração e no roteiro manual. |
| Integração contínua | **GitHub Actions** | Em toda PR roda formatação, lint, tipos, testes unitários, build, testes de contrato e testes de integração (Postgres e Anvil). Não usa segredos. | Ações referenciadas por versão maior (ver `SECURITY.md`). |
| Documentação | **Mermaid** dentro dos `.md` | Os diagramas ficam versionados junto com o texto e renderizam no GitHub. | Diagramas grandes ficam densos. |

## Alternativas que o guia de estudo lista

O guia diz que a escolha da stack é do grupo e que o relatório deve justificar cada uma. Ele lista opções gratuitas por camada. Não fizemos uma avaliação formal entre elas: onde o TAP já fixava a ferramenta, seguimos o TAP; nas lacunas, a tabela "Escolhas da equipe" explica o critério.

| Camada | Opções que o guia cita | O que usamos e por quê |
|---|---|---|
| Cadeia local e testnet | Anvil ou Hardhat; Sepolia | Anvil, porque já vem no Foundry que o TAP pede; Sepolia, pelo TAP |
| Biblioteca de cadeia | ethers.js, viem, web3.py | viem, pelo TAP |
| Backend e API | NestJS, FastAPI, Go, Rust, Spring | Route Handlers do Next.js, pelo TAP: um só processo para telas e API |
| Banco e ledger | PostgreSQL com partidas dobradas; ledgers dedicados (TigerBeetle, Formance) | PostgreSQL, pelo TAP, com `accounts` + `transfers` em vez de partidas dobradas (decisão registrada em `ARCHITECTURE.md`) |
| Filas e eventos | Kafka, NATS, Redis Streams | Nenhuma: sem worker, a confirmação avança na consulta de status |
| Chaves e assinatura | Keystore, SoftHSM, multisig; MPC/HSM comercial | Chave em variável de ambiente, só aceitável em testnet |
| Infra | Docker Compose; Kubernetes | Docker Compose, só para o banco |

## Limites e evolução

Nem todo limite abaixo é da ferramenta. Alguns são **decisões de escopo**: o TAP exclui garantia de segurança para produção, testes de estresse e suporte após o ciclo, e o SPEC adia o worker dedicado. Outros vêm **da ferramenta ou da rede**. A coluna "Origem" separa os dois, e o último campo mostra o que a V1 já deixa pronto para o próximo passo. Como o mercado e a regulação tratam cada ponto está em [`MERCADO.md`](MERCADO.md).

| Limite | Origem | Próximo passo | Como a V1 prepara o terreno |
|---|---|---|---|
| Chave da tesouraria em variável de ambiente, 100% hot | Escopo (TAP: sem garantia de segurança para produção) | Assinatura isolada (HSM, MPC ou multisig), carteira hot pequena e cold com quórum | Só `chain.ts` assina com a chave da tesouraria, então a troca fica num único módulo |
| Sem worker nem fila | Escopo (SPEC: worker dedicado adiado) | Processo em segundo plano que chama `advance()` periodicamente e um indexador de eventos | `advance()` e `scanInbound()` já são idempotentes e independentes de quem os chama |
| Banco em instância única | Escopo | Réplica, backup automático e monitoramento | As garantias de saldo vivem no banco (`UNIQUE`, `CHECK`) e sobrevivem a essa mudança |
| Sem limitação de taxa na API | Escopo (TAP: sem testes de estresse) | Limite por IP e por usuário nas rotas `/api` e na criação de contas | Todas as rotas passam por `requireAccount` e `respond`, o ponto natural para esse controle |
| Dependência da Privy para login e chave do usuário | Ferramenta | Camada de abstração para trocar de provedor e plano para indisponibilidade | No servidor, o acesso à Privy está concentrado em `auth.ts`; o resto do código recebe só a identidade e o endereço |
| RPC gratuito limita `eth_getLogs`; 2 confirmações | Ferramenta e rede | Provedor pago e espera pela finalização (`finalized`) ou pelo número de confirmações de mercado | `SCAN_CHUNK_BLOCKS` e `CONFIRMATIONS` são configuração, não constantes |
