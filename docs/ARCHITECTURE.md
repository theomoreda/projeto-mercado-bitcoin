# Arquitetura

Princípio central (do guia de referência): **o ledger guarda o saldo; a blockchain só move o dinheiro.** O saldo custodial vive no Postgres; só o módulo `chain.ts` toca a rede.

Este documento descreve **como o sistema é organizado e por que**. Para a justificativa das ferramentas, veja [`STACK.md`](STACK.md); para a comparação com o mercado e a regulação, [`MERCADO.md`](MERCADO.md); para o que a PoC garante e o que aceita como risco, [`SECURITY.md`](SECURITY.md); para o roteiro de apresentação, [`DEMO.md`](DEMO.md).

## Visão geral

O MB Wallet Bridge simula uma **conta custodial** do Mercado Bitcoin (um saldo num banco de dados) ligada a uma **carteira pessoal** na blockchain (embedded wallet, na Sepolia). O usuário entra com e-mail, ativa a carteira e move Mock USDC nos dois sentidos.

São dois saldos com duas fontes de verdade: a **Conta MB** vive no Postgres; a **carteira** vive na blockchain. Mover dinheiro não cria nem destrói nada: o Mock USDC muda de lugar entre a **tesouraria** (que lastreia a Conta MB) e a carteira do usuário. A reconciliação confere isso a qualquer momento.

## Componentes

```mermaid
flowchart TB
    U["Navegador<br/>Next.js + Privy<br/>(login por e-mail, carteira embutida)"]
    A["Rotas /api<br/>(Next.js Route Handlers)"]
    L[("Ledger<br/>Postgres: accounts, transfers")]
    C["chain.ts<br/>(viem)"]
    T["Tesouraria<br/>EOA do servidor"]
    B["Sepolia<br/>MockUSDC (ERC-20, 6 casas)"]

    U -- "token Privy em toda chamada" --> A
    A --> L
    A --> C
    C -- "assina MB → carteira" --> T
    C <-- "recibos, logs, saldos" --> B
    U -- "carteira embutida assina carteira → MB" --> B
```

| Peça | Papel |
|---|---|
| `src/lib/money.ts` | Parse, truncamento e formatação de valores. Tudo `bigint`: centavos no ledger, micro-unidades (6 casas) no token. |
| `src/lib/ledger.ts` | Operações atômicas do saldo: reservar, baixar, estornar, creditar. Cada uma condicionada ao estado no próprio `UPDATE`. |
| `src/lib/chain.ts` | Único acesso à rede: assina txs da tesouraria, lê recibos, nonces, saldos e eventos, envia cancelamentos. |
| `src/lib/transfers.ts` | Orquestra ledger + cadeia: cria transferências, `advance()` (confirmação preguiçosa), `creditInbound()`, `scanInbound()`. |
| `src/lib/reconcile.ts` | Invariantes de saldo por conta e da tesouraria. |
| `src/lib/deps.ts` | Dependências injetadas nos handlers (banco, verificador Privy, cadeia, config); os testes trocam por versões falsas. |

| `src/lib/auth.ts` | Valida o token da Privy, devolve a identidade e consulta na Privy o endereço da carteira do usuário. |
| `src/lib/account.ts` | `requireAccount`: autentica e cria a conta no primeiro acesso (ver "Conta de demonstração e acesso"). |
| `src/lib/wallet.ts`, `src/lib/me.ts` | Ativação da carteira (`POST /api/wallet`) e painel (`GET /api/me`, que também dispara a varredura de entradas). |
| `src/lib/http.ts` | `HttpError` e `respond`: erros esperados viram JSON com código estável; o inesperado vira 500. |
| `src/app/api/*/route.ts` | Rotas finas: só chamam os handlers de `src/lib` com as dependências reais. |

Não há worker nem indexador: a confirmação avança quando a tela consulta o status (`GET /api/transfers/:id`), e a varredura de entradas roda no `GET /api/me`.

## Quem faz o quê e em quem confiamos

| Parte | Guarda | Decide | Nunca faz |
|---|---|---|---|
| Navegador | O token da Privy e a tela | Só apresenta e pede à carteira a assinatura da volta | Decidir valor creditado, endereço de destino ou saldo |
| Privy | O login e a chave da carteira do usuário | Quem é o usuário (token) e a assinatura da volta | Entregar a chave à aplicação |
| Servidor | A chave da tesouraria (variável de ambiente) | Valida o token, autoriza, assina a ida, credita a volta pelo evento on-chain | Confiar em valor ou endereço enviados pelo cliente |
| Postgres | Saldos da Conta MB e histórico de transferências | Recusa estados inválidos (`CHECK`, `UNIQUE`, `UPDATE … WHERE`) | Aceitar saldo negativo ou hash repetido |
| Sepolia | Os tokens (saldos da carteira e da tesouraria), recibos e eventos | É a fonte de verdade do que aconteceu on-chain | — |

## Conta de demonstração e acesso

Qualquer e-mail que confirmar o código da Privy entra. Na primeira vez, `requireAccount` cria a conta com o e-mail em minúsculas. Só os e-mails listados em `DEMO_EMAILS` nascem com `INITIAL_BALANCE`; os demais nascem com saldo 0. A razão é o lastro: o `seed` só emite Mock USDC para quem está em `DEMO_EMAILS`, e saldo sem token correspondente quebraria a reconciliação (RNF-04). Ou seja, `DEMO_EMAILS` não restringe o acesso: define quem recebe saldo e lastro.

## Modelo de dados

- **`accounts`**: `available_cents`, `reserved_cents`, `excess_micro` (sobra abaixo de 1 centavo), `initial_micro`, `wallet_address` (único), `last_scanned_block`. `CHECK` impede saldo negativo.
- **`transfers`**: `direction`, `amount_micro`, `status` (`PROCESSANDO` → `CONFIRMADA` | `FALHOU`), `tx_hash` **único** (RNF-02), `client_request_id` **único** (duplo clique), `nonce` e `raw_tx` (só na ida), `expires_at`, `failure_reason`.

## De onde vem o saldo (lastro)

```mermaid
flowchart LR
    S["npm run seed<br/>(emite Mock USDC)"] --> T["Tesouraria<br/>(saldo on-chain)"]
    T -- "ida: transfer assinado pelo servidor" --> W["Carteira do usuário<br/>(Privy)"]
    W -- "volta: transfer assinado pela carteira" --> T
    T -. "lastreia" .-> L[("Conta MB<br/>(saldo no Postgres)")]
```

1. **Emissão:** só o `seed` emite Mock USDC, com a chave da tesouraria. Ele emite apenas o que falta para o saldo on-chain chegar ao esperado da reconciliação (`topUpTreasury`).
2. **Ida (Conta MB → carteira):** o servidor reserva o valor no ledger e a tesouraria envia os tokens para a carteira. O saldo da carteira existe porque esses tokens saíram da tesouraria.
3. **Volta (carteira → Conta MB):** a carteira envia os tokens de volta à tesouraria; o servidor credita no ledger o valor do evento `Transfer`.
4. **Resultado:** o total de tokens só muda pelo `seed`. O resto é movimento entre a tesouraria (lastro da Conta MB) e as carteiras. A Privy guarda a chave da carteira, mas não cria saldo.

## Fluxo Conta MB → carteira

```mermaid
sequenceDiagram
    participant U as Navegador
    participant A as /api/transfers
    participant DB as Ledger
    participant N as Sepolia
    U->>A: POST {MB_TO_WALLET, valor, clientRequestId}
    A->>DB: BEGIN, lock da tesouraria, reserva (available ≥ x)
    A->>A: assina transfer (nonce = max(pending, maior nonce no banco + 1))
    A->>DB: grava hash, nonce e raw_tx, COMMIT
    A->>N: broadcast
    loop consulta a cada 3 a 15 s
        U->>A: GET /api/transfers/:id → advance()
        A->>N: recibo / nonce
    end
    A->>DB: ≥ N confirmações: baixa a reserva (CONFIRMADA)
```

`advance()` para a ida:

| Situação na rede | Ação |
|---|---|
| Minerado com sucesso, ≥ `CONFIRMATIONS` | `settleOutbound`: baixa a reserva |
| Minerado e revertido, ≥ `CONFIRMATIONS` | `refundOutbound`: devolve ao disponível |
| Nó não conhece o tx | Retransmite o `raw_tx` gravado |
| Sem recibo e nonce já consumido por outro tx | Estorna: o nosso nunca vai minerar |
| Sem recibo e `expires_at` vencido | Envia cancelamento (mesmo nonce, 0 ETH para si, taxa ≥ 130%); estorna quando o nonce for consumido |

## Fluxo carteira → Conta MB

1. A carteira embutida assina `transfer(tesouraria, valor)` no navegador, sem pop-up (`showWalletUIs: false`).
2. `POST /api/transfers {WALLET_TO_MB, txHash}`: o servidor só aceita um tx visível na rede, **enviado pela carteira desta conta para a tesouraria**.
3. `creditInbound()`: com ≥ `CONFIRMATIONS`, credita **o valor do evento `Transfer` do recibo**. Revertido → `FALHOU`, sem mexer no ledger. Não há crédito otimista.
4. Recuperação: `scanInbound()` lê os eventos `Transfer(carteira → tesouraria)` desde `last_scanned_block` e chama a mesma `creditInbound()`. Cobre quem fechou a aba antes de avisar o servidor.

## Estados

```mermaid
stateDiagram-v2
    [*] --> PROCESSANDO: reserva (ida) / tx visto (volta)
    PROCESSANDO --> CONFIRMADA: ≥ N confirmações
    PROCESSANDO --> FALHOU: revertido / substituído / expirado (na ida, estorna)
```

## Reconciliação

Em micro-unidades, depois de fechar tudo o que já tem confirmações suficientes:

- **Por conta:** `custodial + carteira + entradas_em_trânsito − saídas_em_trânsito = inicial`
- **Tesouraria:** `on-chain = Σ custodial + entradas_em_trânsito − saídas_em_trânsito + lastro dos DEMO_EMAILS sem conta`

O último termo é `INITIAL_BALANCE` para cada e-mail de `DEMO_EMAILS` que ainda não entrou: o `seed` já emitiu o lastro dele, mas a conta só nasce no primeiro login. Sem esse termo, um e-mail que nunca entrou geraria uma diferença falsa. A falta de lastro para um e-mail continua sendo alertada.

"Em trânsito" quer dizer já minerado e ainda sem `CONFIRMATIONS`: uma entrada que saiu da carteira e ainda não foi creditada, ou uma saída que já chegou à carteira e ainda está reservada. `npm run reconcile` sai com código 1 se houver diferença.

## Decisões

| Decisão | Motivo | Alternativa descartada |
|---|---|---|
| Um só app Next.js, sem worker | Enxuto: uma conta demo não precisa de fila | Serviço de carteira separado + indexador |
| Regras de saldo no banco (`CHECK`, `UNIQUE`, `UPDATE … WHERE`) | A garantia vale mesmo com bug na aplicação ou concorrência | Lock na aplicação |
| Hash gravado antes do broadcast | Se o processo cair, o tx pode ser retransmitido e acompanhado | Gravar o hash depois de enviar |
| Nonce `max(pending, banco + 1)` sob lock consultivo | Um tx assinado e commitado, mas ainda não transmitido, não aparece no `pending` do nó | Só `pending` do nó (gera nonce duplicado) |
| Endereço da carteira vem da Privy, não do cliente | Impede direcionar fundos para endereço externo (fora do escopo) | Aceitar o endereço enviado pelo navegador |
| Valor creditado vem do evento on-chain | O cliente não decide quanto é creditado | Confiar no valor informado |
| `CONFIRMATIONS = 2` (configurável) | A finalização da Sepolia leva ~13 min, inviável no Demo Day | `finalized` |
| `accounts` + `transfers` em vez de partidas dobradas | Dão as garantias pedidas com menos peças | Ledger de partidas dobradas completo |
| Testes de cadeia no Anvil | Determinístico, rápido, sem credenciais | Testes contra a Sepolia |
| Login aberto; saldo só para `DEMO_EMAILS` | A demo não depende de lista prévia, e o ledger nunca tem saldo sem lastro | Lista de permissão (recusar os demais com 403) |
| `seed` incremental (`topUpTreasury`) | Um alvo fixo emitiria demais depois que alguma conta já moveu saldo para a carteira | Emitir `DEMO_EMAILS × saldo` a cada execução |
| Falha de RPC na consulta de status devolve o estado atual | Um erro 500 só assustaria o usuário; nenhuma transição acontece fora do `advance` | Propagar o erro |

A escolha das ferramentas (Next.js, Privy, viem, Postgres, Drizzle, Foundry e as demais) está justificada em [`STACK.md`](STACK.md).

## Ambientes e testes

| Ambiente | Cadeia | Banco | Para quê |
|---|---|---|---|
| Unitários (`src/**/*.test.ts`) | — | — | Regras puras: `money`, `chain`, `erc20`, `transfer-ui` |
| Integração (`tests/integration`) | Anvil local, um por arquivo | `mb_wallet_bridge_test` (Postgres real) | Ledger, fluxos nos dois sentidos, varredura, reconciliação |
| Contratos (`contracts/test`) | `forge test` | — | `MockUSDC` (fuzz) e `Deploy.s.sol` |
| Telas (`e2e`, Playwright) | — (`/api` simulado) | — | Jornada no navegador, acessibilidade |
| Demonstração e roteiro manual | Sepolia + RPC gerenciado | Postgres do Docker Compose | Demo Day (`DEMO.md`) |
| CI (GitHub Actions) | Anvil no runner | Postgres como serviço | Tudo acima, a cada PR |

## Requisitos do TAP e onde são atendidos

| Requisito | Onde | Verificação |
|---|---|---|
| RF-01 Entrar com e-mail e código | `LoginForm.tsx` (Privy headless), `auth.ts`, `account.ts` | `me.test.ts`; e2e "Login"; aceite em Sepolia |
| RF-02 Ativar a carteira e ver o endereço | `WalletCard.tsx`, `wallet.ts` (`POST /api/wallet`) | `wallet.test.ts`; e2e "Início e wallet" |
| RF-03 Dois saldos separados e rotulados | `AccountCard.tsx`, `WalletCard.tsx`, `me.ts` | `wallet.test.ts`; aceite em Sepolia |
| RF-04 Conta MB → carteira | `transfers.ts` (`startOutbound`, `advance`) | `outbound.test.ts`; aceite em Sepolia |
| RF-05 Carteira → Conta MB | `TransferForm.tsx`, `transfers.ts` (`creditInbound`, `scanInbound`) | `inbound.test.ts`, `scan.test.ts`; aceite em Sepolia |
| RF-06 Bloqueio de valor inválido, com motivo | `money.ts` (`parseAmount`), `transfer-ui.ts` | `money.test.ts`, `transfer-ui.test.ts`, `outbound.test.ts` |
| RF-07 Estado da operação | `TransferStatus.tsx`, `GET /api/transfers/:id` | `transfer-ui.test.ts`; e2e das transferências |
| RF-08 Link para o explorador | `TransferStatus.tsx` (`NEXT_PUBLIC_EXPLORER_URL`) | e2e das transferências; aceite em Sepolia |
| RF-10 Falha devolve a reserva e a tela avisa | `ledger.ts` (estorno), `TransferStatus.tsx` | `outbound.test.ts`, `stuck.test.ts`, `transfer-ui.test.ts` |
| RNF-01 Só Sepolia, com aviso de rede errada | `NetworkGuard.tsx`; `chain.ts` recusa outra rede antes de assinar | `chain.test.ts`; e2e "rede errada" |
| RNF-02 Hash afeta o ledger no máximo uma vez | `UNIQUE(tx_hash)` em `schema.ts` | `ledger.test.ts`, `inbound.test.ts`, `scan.test.ts` |
| RNF-03 Sem ponto flutuante no saldo | `bigint` de ponta a ponta; regra do ESLint nos módulos de saldo | `money.test.ts`; `npm run lint` |
| RNF-04 Soma dos saldos constante e verificável | `reconcile.ts`, `npm run reconcile`, `GET /api/reconciliation` | `reconcile.test.ts`; aceite em Sepolia |
| RNF-05 Sem extensão nem documentação | Login headless, carteira embutida, assinatura sem pop-up | Aceite em Sepolia (26/11) |
| RNF-06 Registro de cada transferência | Tabela `transfers` (hash, valor, sentido, estado) | `ledger.test.ts` |
| RNF-07 Sobe em outra máquina | `README.md`, `.env.example`, `contracts/script/Deploy.s.sol` | Clone limpo seguindo o README (26/11); CI |
| RNF-08 Repositório público, MIT, docs | `LICENSE`, `docs/` | — |

O TAP não define RF-09 (a linha está vazia); a premissa registrada no SPEC é que o requisito não existe.

## Glossário

| Termo | Significado |
|---|---|
| Conta MB, custodial | O saldo simulado do usuário, guardado no Postgres (ledger). |
| Tesouraria | A conta on-chain controlada pelo servidor; guarda o Mock USDC que lastreia as Contas MB. |
| Carteira (embedded wallet) | A carteira do usuário na Sepolia, criada e guardada pela Privy. |
| Lastro | Os tokens na tesouraria que correspondem aos saldos das Contas MB. |
| Reserva | Parte do saldo separada ao iniciar uma ida, liquidada só com confirmação. |
| Confirmações | Blocos minerados depois do bloco da transação (`CONFIRMATIONS`, padrão 2). |
| Em trânsito | Já minerado, mas ainda sem confirmações suficientes. |
| Nonce | Contador de transações de uma conta; precisa ser único e sequencial. |
| Reconciliação | Conferência de que as somas fecham, por conta e na tesouraria. |
