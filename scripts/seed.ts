// Emite Mock USDC para a tesouraria até o lastro que a reconciliação espera:
// saldo custodial das contas existentes + INITIAL_BALANCE de cada e-mail de DEMO_EMAILS sem conta.
import "./env.ts";
import { formatEther } from "viem";
import { tokenBalance } from "../src/lib/chain.ts";
import { appDeps } from "../src/lib/deps.ts";
import { formatMicro } from "../src/lib/money.ts";
import { topUpTreasury } from "../src/lib/reconcile.ts";

const deps = appDeps();
if (deps.config.demoEmails.length === 0) throw new Error("Defina DEMO_EMAILS em .env.local");

const { mintedMicro, expectedMicro } = await topUpTreasury(deps);
const ctx = await deps.chain();
const eth = await ctx.publicClient.getBalance({ address: ctx.treasury.address });

console.log(`Tesouraria ${ctx.treasury.address}`);
console.log(`  lastro esperado: ${formatMicro(expectedMicro)} USDC`);
console.log(`  emitido agora:   ${formatMicro(mintedMicro)} USDC`);
console.log(
  `  saldo:           ${formatMicro(await tokenBalance(ctx, ctx.treasury.address))} USDC`,
);
console.log(`  ETH p/ taxas:    ${formatEther(eth)}`);
