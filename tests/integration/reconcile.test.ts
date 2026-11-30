import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promisify } from "node:util";
import { erc20Abi } from "viem";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { accounts } from "../../src/db/schema.ts";
import { reconcile, topUpTreasury } from "../../src/lib/reconcile.ts";
import { handleCreateTransfer, handleGetTransfer } from "../../src/lib/transfers.ts";
import { handleMe } from "../../src/lib/me.ts";
import { handleActivateWallet } from "../../src/lib/wallet.ts";
import { KEYS, startChain, type TestChain } from "./anvil.ts";
import { db, resetDb } from "./db.ts";
import { makeDeps, req } from "./deps.ts";

let c: TestChain;
const WALLET = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8" as const;
const deps = () => makeDeps({ demo: { email: "demo@x.com", wallet: WALLET } }, c.ctx);
/** Dois e-mails na demo, mas só "demo" entra: "other" nunca cria conta. */
const depsTwoEmails = () =>
  makeDeps(
    {
      demo: { email: "demo@x.com", wallet: WALLET },
      other: { email: "other@x.com" },
    },
    c.ctx,
  );

const toWallet = async (amount: string) => {
  const res = await handleCreateTransfer(
    req("/api/transfers", "tok-demo", {
      direction: "MB_TO_WALLET",
      amount,
      clientRequestId: randomUUID(),
    }),
    deps(),
  );
  return (await res.json()).id as string;
};
const toMb = async (amount: bigint) => {
  const hash = await c.user.writeContract({
    address: c.token,
    abi: erc20Abi,
    functionName: "transfer",
    args: [c.ctx.treasury.address, amount],
  });
  await c.pub.waitForTransactionReceipt({ hash });
  return hash;
};
const poll = (id: string) => handleGetTransfer(req(`/api/transfers/${id}`, "tok-demo"), deps(), id);

beforeAll(async () => {
  c = await startChain(8554);
});
afterAll(() => c?.stop());
beforeEach(async () => {
  await resetDb();
  await c.testClient.setAutomine(true);
  await c.setTokenBalance(WALLET, 0n);
  await c.setTokenBalance(c.ctx.treasury.address, 1_000_000_000n); // lastro exato de 1 conta demo
  await handleActivateWallet(req("/api/wallet", "tok-demo", {}), deps());
});

describe("reconcile", () => {
  it("ida e volta concluídas: tudo fecha em zero", async () => {
    await poll(await toWallet("100"));
    await c.mine(1);
    await poll((await db.query.transfers.findFirst())!.id);
    await toMb(40_123_456n); // 6 casas: excedente precisa fechar sem resíduo
    await c.mine(1);

    const r = await reconcile(deps());
    expect(r.ok).toBe(true);
    expect(r.accounts[0]).toMatchObject({ diffMicro: 0n, inTransitMicro: 0n });
    expect(r.treasury?.diffMicro).toBe(0n);
    expect((await db.select().from(accounts))[0].availableCents).toBe(100_000n - 10_000n + 4_012n);
  });

  it("valores em trânsito (minerados, ainda sem confirmações) não contam como diferença", async () => {
    await poll(await toWallet("20")); // ida já concluída: a carteira tem saldo para a volta
    await c.mine(1);
    await reconcile(deps());
    await c.testClient.setAutomine(false);
    await toWallet("10"); // ida: reservada na custódia e, minerada, já na carteira
    await c.user.writeContract({
      address: c.token,
      abi: erc20Abi,
      functionName: "transfer",
      args: [c.ctx.treasury.address, 3_000_000n],
    }); // volta: sai da carteira, ainda não creditada
    await c.mine(1); // as duas com 1 confirmação (CONFIRMATIONS = 2)
    const r = await reconcile(deps());
    expect(r.ok).toBe(true);
    expect(r.accounts[0].inTransitMicro).toBe(3_000_000n - 10_000_000n);
    expect(r.treasury?.diffMicro).toBe(0n);
  });

  it("dois e-mails na demo e só um login: o lastro do que não entrou não é diferença", async () => {
    await c.setTokenBalance(c.ctx.treasury.address, 2_000_000_000n); // seed: 2 × 1.000,00
    const r = await reconcile(depsTwoEmails());
    expect(r.ok).toBe(true);
    expect(r.accounts).toHaveLength(1);
    expect(r.treasury).toMatchObject({
      onchainMicro: 2_000_000_000n,
      unclaimedMicro: 1_000_000_000n,
      diffMicro: 0n,
    });

    await poll(await toWallet("100")); // a conta que entrou movimenta; o lastro do outro fica
    await c.mine(1);
    const after = await reconcile(depsTwoEmails());
    expect(after.ok).toBe(true);
    expect(after.treasury?.diffMicro).toBe(0n);
  });

  it("login de e-mail fora de DEMO_EMAILS não cria saldo sem lastro: a tesouraria continua fechando", async () => {
    const base = deps();
    const withOutsider = {
      ...base,
      verify: async (t: string) =>
        t === "tok-outsider"
          ? { privyUserId: "did:privy:outsider", email: "fora@x.com" }
          : base.verify(t),
    };
    expect((await handleMe(req("/api/me", "tok-outsider"), withOutsider)).status).toBe(200);
    const r = await reconcile(base);
    expect(r.accounts).toHaveLength(2);
    expect(r.ok).toBe(true);
    expect(r.treasury?.diffMicro).toBe(0n);
  });

  it("seed emite só o lastro que falta, descontando o que já foi para carteiras", async () => {
    // "demo" já entrou e mandou 100,00 para a carteira; "other" ainda não entrou.
    await poll(await toWallet("100"));
    await c.mine(1);
    // Tesouraria: 900,00 da conta demo. Falta o lastro de "other" (1.000,00), não 1.100,00.
    expect(await topUpTreasury(depsTwoEmails())).toMatchObject({
      mintedMicro: 1_000_000_000n,
      expectedMicro: 1_900_000_000n,
    });
    const r = await reconcile(depsTwoEmails());
    expect(r.ok).toBe(true);
    expect(r.treasury?.onchainMicro).toBe(1_900_000_000n);
    // Rodar de novo não emite nada.
    expect((await topUpTreasury(depsTwoEmails())).mintedMicro).toBe(0n);
  });

  it("lastro faltando para o e-mail que ainda não entrou continua sendo alertado", async () => {
    // Tesouraria só com o lastro de 1 conta, mas a demo tem 2 e-mails.
    const r = await reconcile(depsTwoEmails());
    expect(r.ok).toBe(false);
    expect(r.treasury?.diffMicro).toBe(-1_000_000_000n);
  });

  it("diferença forçada no ledger vira alerta", async () => {
    await db.update(accounts).set({ availableCents: 100_001n });
    const r = await reconcile(deps());
    expect(r.ok).toBe(false);
    expect(r.accounts[0].diffMicro).toBe(10_000n);
    expect(r.treasury?.diffMicro).toBe(-10_000n);
  });

  it("varredura muito atrasada (RPC com faixa pequena de logs) alcança o topo antes de calcular", async () => {
    const tight = { ...deps(), config: { ...deps().config, scanChunkBlocks: 2n } };
    const ranges: bigint[] = [];
    const getContractEvents = c.ctx.publicClient.getContractEvents.bind(c.ctx.publicClient);
    const spy = {
      ...c.ctx,
      publicClient: {
        ...c.ctx.publicClient,
        getBlockNumber: c.ctx.publicClient.getBlockNumber.bind(c.ctx.publicClient),
        getContractEvents: (async (args: { fromBlock: bigint; toBlock: bigint }) => {
          ranges.push(args.toBlock - args.fromBlock + 1n);
          if (args.toBlock - args.fromBlock + 1n > 2n)
            throw new Error("faixa acima do limite do RPC");
          return getContractEvents(args as never);
        }) as never,
      },
    } as typeof c.ctx;
    await poll(await toWallet("20"));
    await c.mine(1);
    await poll((await db.query.transfers.findFirst())!.id);
    await c.mine(60); // > 20 janelas de 2 blocos
    await toMb(5_000_000n);
    await c.mine(1);

    const r = await reconcile({ ...tight, chain: async () => spy });
    expect(r.ok).toBe(true);
    expect(Math.max(...ranges.map(Number))).toBeLessThanOrEqual(2);
    expect((await db.select().from(accounts))[0].availableCents).toBe(100_000n - 2_000n + 500n);
  });

  it("npm run reconcile sai com 0 quando fecha e ≠ 0 quando há diferença", async () => {
    expect(await db.select().from(accounts)).toHaveLength(1);
    const env = {
      ...process.env,
      RPC_URL: c.rpcUrl,
      TREASURY_PRIVATE_KEY: KEYS.treasury,
      NEXT_PUBLIC_TOKEN_ADDRESS: c.token,
      CONFIRMATIONS: "2",
      // Fixos aqui: o script carrega .env.local, que não sobrescreve o que já está definido.
      // Sem isso, o DEMO_EMAILS de desenvolvimento da máquina vaza para o teste.
      DEMO_EMAILS: "demo@x.com",
      INITIAL_BALANCE: "1000.00",
    };
    const run = promisify(execFile);
    const ok = await run("node", ["scripts/reconcile.ts"], { env });
    expect(ok.stdout).toMatch(/Tudo confere/);

    await db.update(accounts).set({ availableCents: 99_999n });
    await expect(run("node", ["scripts/reconcile.ts"], { env })).rejects.toMatchObject({
      code: 1,
      stdout: expect.stringMatching(/DIFERENÇA/),
    });
  });
});
