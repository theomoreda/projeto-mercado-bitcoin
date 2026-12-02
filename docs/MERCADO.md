# A PoC diante do mercado e da regulação

Este documento compara as decisões da PoC com a prática de exchanges e com a regulação brasileira. Ele segue a estrutura do guia de estudo do projeto: as oito perguntas sobre operação de custódia e os "problemas difíceis" em que um sistema ingênuo perde dinheiro.

> Pesquisa feita em 01/12/2026 em fontes públicas (links ao final de cada seção). Não é parecer jurídico: as citações de normas resumem o que as fontes dizem, e qualquer uso fora do contexto acadêmico deve conferir o texto oficial no site do Banco Central.

## Contexto regulatório em uma página

O Banco Central publicou em 10/11/2025 as Resoluções BCB nº 519, 520 e 521, que regulamentam a Lei nº 14.478/2022 (marco legal dos ativos virtuais) e entraram em vigor em 02/02/2026. Elas se aplicam às prestadoras de serviços de ativos virtuais (PSAVs), categoria em que se enquadra o Mercado Bitcoin.

| Norma | O que trata | Por que importa para esta PoC |
|---|---|---|
| Res. BCB 519 | Autorização para funcionar | Contexto: quem pode operar custódia no Brasil |
| Res. BCB 520 | Constituição e funcionamento das PSAVs: segregação patrimonial, prova de reservas, PLD/FT, segurança cibernética e a Travel Rule | É a norma que corresponde à custódia, ao lastro e à reconciliação que a PoC simula |
| Res. BCB 521 | Ativos virtuais no mercado de câmbio; exige que a PSAV identifique o dono de carteira autocustodiada em certas operações | A carteira da PoC é autocustodiada (a chave fica com a Privy, a serviço do usuário) |

Pontos da Res. BCB 520 que dialogam diretamente com o projeto:

- **Segregação patrimonial:** carteiras distintas para ativos de clientes e para uso próprio, com auditoria independente periódica.
- **Prova de reservas:** obrigação de demonstrar que a prestadora tem os ativos que declara ter em nome dos clientes (art. 2º, XIII); os métodos ficam na política de segregação (art. 30, II).
- **Travel Rule:** dados de remetente e beneficiário em cada transferência, com implantação em duas fases (art. 89).

A `reconciliação` da PoC é, em escala de laboratório, o mesmo raciocínio da prova de reservas: o saldo on-chain da tesouraria tem de cobrir exatamente o que o ledger deve aos clientes.

Fontes: [Res. BCB 520 (texto oficial)](https://www.bcb.gov.br/estabilidadefinanceira/exibenormativo?tipo=Resolu%C3%A7%C3%A3o%20BCB&numero=520) · [Res. BCB 521 (texto oficial)](https://www.bcb.gov.br/estabilidadefinanceira/exibenormativo?tipo=Resolu%C3%A7%C3%A3o%20BCB&numero=521) · [Mattos Filho](https://www.mattosfilho.com.br/unico/normas-regulamentacao-ativos-virtuais/) · [InfoMoney](https://www.infomoney.com.br/onde-investir/bc-define-regras-para-o-mercado-de-criptomoedas-no-brasil-veja-o-que-muda/) · [RSM](https://www.rsm.global/brazil/en/node/331) · [Machado Meyer](https://www.machadomeyer.com.br/pt/inteligencia-juridica/publicacoes-ij/bancario-seguros-e-financeiro-ij/bcb-regulamenta-o-mercado-de-ativos-virtuais-no-brasil)

## As oito perguntas do guia

### 1. Quantas confirmações e por quê?

**PoC:** 2 confirmações (~24 s), configurável em `CONFIRMATIONS`. A finalização da Ethereum (e da Sepolia) leva duas épocas de 32 slots de 12 s, cerca de 13 a 15 minutos, o que não cabe numa demonstração ao vivo. O risco de reorg raso é aceito porque a rede é de teste.

**Mercado:** a Coinbase exige 14 confirmações para ETH e tokens ERC-20 (e 2 para Bitcoin); a Kraken publica um número por ativo e credita Bitcoin com 4 confirmações. Ou seja, nenhuma exchange relevante credita ETH com 2 blocos. Em produção, o caminho seria o número de mercado ou esperar o bloco `finalized`; na PoC isso é só mudar a configuração.

Fontes: [ethereum.org, finalização](https://ethereum.org/roadmap/single-slot-finality/) · [Coinbase, confirmações](https://help.coinbase.com/en/coinbase/getting-started/crypto-education/glossary/confirmations) · [Kraken, tempos de depósito](https://support.kraken.com/articles/203325283-cryptocurrency-deposit-processing-times)

### 2. Carteira omnibus ou segregada? Quanto custa varrer os endereços de depósito?

**PoC:** omnibus. Uma única tesouraria guarda o lastro de todas as Contas MB, e o saldo de cada cliente é uma linha no ledger. Não há custo de varredura: o depósito (a "volta") sai da carteira do próprio usuário direto para a tesouraria, e o servidor reconhece o remetente porque o endereço da carteira está ligado à conta.

**Mercado:** o modelo mais comum é um endereço de depósito por cliente, varrido periodicamente para carteiras omnibus. A Fireblocks lembra que, nesse desenho, a taxa de rede é paga duas vezes (no depósito e na varredura) e recomenda varrer uma vez por dia, quando as taxas estão mais baixas; a Binance descreve a mesma consolidação para suas hot wallets.

**Regulação:** "segregação" na Res. BCB 520 é entre ativos de clientes e ativos da própria prestadora, não necessariamente um endereço por cliente. Na PoC, o Mock USDC da tesouraria é todo lastro de clientes (o `seed` só emite o que o ledger deve), mas o ETH usado para pagar taxas é da operação e fica na mesma conta. Numa versão real, taxas sairiam de uma carteira operacional separada.

Fontes: [Fireblocks, estruturas de cofre](https://developers.fireblocks.com/docs/vault-structures) · [Binance, consolidação](https://www.binance.com/ar/square/post/261830) · [InfoMoney](https://www.infomoney.com.br/onde-investir/bc-define-regras-para-o-mercado-de-criptomoedas-no-brasil-veja-o-que-muda/)

### 3. Que fração fica na hot wallet? Como a cold é reabastecida e quem aprova?

**PoC:** 100% hot. A tesouraria é uma chave em variável de ambiente do servidor, aceitável só porque o token não tem valor.

**Mercado:** depois do ataque à infraestrutura de hot wallets da Binance em novembro de 2026, várias exchanges divulgaram suas proporções: a Coinbase diz manter mais de 99% dos ativos de clientes offline; a OKX, mais de 95%; a Gate, 88,26% em cold storage. A Coinbase descreve a cold storage como exigindo várias pessoas, em locais diferentes, para revisar e assinar uma movimentação. É essa separação (hot pequena e automatizada, cold grande e com quórum humano) que a PoC não tem.

Fontes: [Cointelegraph](https://cointelegraph.com/news/binance-hack-puts-crypto-exchanges-cold-wallet-ratio-under-spotlight) · [edgeX/BitcoinKE](https://pro.edgex.exchange/en-US/news/article/crypto-exchanges-cold-storage-ratios-binance-hack) · [BloFin Academy](https://blofin.com/academy/education/security/exchange-custody-how-cex-wallets-work)

### 4 a 7. Duplo crédito, nó que cai, valores em trânsito e onde fica a chave

Respondidas em [`SECURITY.md`](SECURITY.md), seção "Perguntas do guia de estudo", com o teste que cobre cada uma. Em resumo: `UNIQUE(tx_hash)` e transições condicionadas no banco; hash e transação assinada gravados antes do envio; a reconciliação separa o que está em trânsito; a chave da tesouraria só existe em variável de ambiente do servidor e só `chain.ts` a usa.

### 8. Que dados a Travel Rule exige no Brasil e quando vale?

**Norma:** Res. BCB 520, art. 89. Segundo a Notabene (fornecedora de soluções de Travel Rule), os dados são nome, conta e carteira de remetente e beneficiário, mais endereço e CPF/CNPJ (ou documento equivalente) do remetente, para transferências de qualquer valor. A implantação tem duas fases: de 02/02/2026 a 02/02/2027 para transferências entre prestadoras no Brasil, e até 02/02/2028 para as internacionais. A Res. BCB 521 acrescenta a identificação do dono de carteira autocustodiada em operações que ela disciplina.

**PoC:** fora do escopo pelo TAP. Ainda assim, o desenho ajuda: a PoC só move valores entre a conta de um usuário identificado e a carteira desse mesmo usuário, cujo endereço o servidor obtém da Privy. Nunca há destino de terceiros.

Fontes: [Notabene, Res. 520](https://notabene.id/post/brazils-central-bank-regulates-virtual-asset-service-providers-what-bcb-resolutions-mean-for-crypto-compliance) · [Chambers](https://chambers.com/articles/o-novo-marco-regulatório-do-banco-central-para-ativos-virtuais-análise-das-resoluções) · [Machado Meyer](https://www.machadomeyer.com.br/pt/inteligencia-juridica/publicacoes-ij/bancario-seguros-e-financeiro-ij/bcb-regulamenta-o-mercado-de-ativos-virtuais-no-brasil)

## Os "problemas difíceis" do guia

| Problema | Situação na PoC | Como | Referência de mercado |
|---|---|---|---|
| Idempotência | Resolvido | `UNIQUE(tx_hash)`, `UNIQUE(client_request_id)` por conta e transições `UPDATE … WHERE status = 'PROCESSANDO'` | Prática padrão; a Res. BCB 520 exige rastreabilidade de cada transferência |
| Reorganização de cadeia | Aceito (testnet) | 2 confirmações; reorg mais profundo não é tratado | Coinbase: 14 confirmações para ETH/ERC-20 |
| Finalidade por rede | Resolvido como configuração | `CONFIRMATIONS` não é constante; só Sepolia | Finalização da Ethereum em ~13 a 15 min |
| Concorrência no saldo | Resolvido | `UPDATE … WHERE available_cents >= x` e `CHECK (available_cents >= 0)`; teste com dois envios simultâneos | — |
| Nonce | Resolvido | Lock consultivo no Postgres e nonce = maior entre o pendente do nó e o último gravado + 1 | — |
| Transação presa | Resolvido | Após a janela de observação, cancelamento com o mesmo nonce e taxa de 130%; estorno só quando o nonce é consumido | — |
| Depósito sem dono | Detectado, sem recuperação | Só são creditados envios da carteira da conta para a tesouraria; tokens de outra origem não viram saldo de ninguém e aparecem como diferença na reconciliação | O guia aponta as saídas usuais: fila de recuperação manual, devolução ou perda |
| Conciliação | Resolvido, sob demanda | `npm run reconcile` por conta e na tesouraria, com valores em trânsito | Res. BCB 520 torna a prova de reservas obrigatória |
| Endereço envenenado | Evitado pelo desenho | O usuário nunca digita nem copia um endereço de destino: a ida vai para a carteira que o servidor obtém da Privy, e a volta vai para a tesouraria indicada pelo servidor | Pesquisa da Carnegie Mellon identificou ao menos 83,8 milhões de dólares em perdas com esse golpe; carteiras como a MetaMask orientam a conferir o endereço inteiro |

Fontes: [CyLab/CMU](https://cylab.cmu.edu/news/2026/01/07-blockchain-address-poisoning.html) · [Tsuchiya et al., "Blockchain Address Poisoning"](https://arxiv.org/html/2501.16681v3) · [MetaMask](https://support.metamask.io/stay-safe/protect-yourself/wallet-and-hardware/address-poisoning-scams) · [Coinbase, confirmações](https://help.coinbase.com/en/coinbase/getting-started/crypto-education/glossary/confirmations)
