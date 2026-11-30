import type { Account } from "../db/schema.ts";
import { authenticate, type Identity } from "./auth.ts";
import type { AppDeps } from "./deps.ts";
import { HttpError } from "./http.ts";
import { createAccount } from "./ledger.ts";

/**
 * Autentica e devolve a conta demo, criando-a no primeiro acesso de qualquer e-mail verificado pelo Privy.
 * Só e-mails de DEMO_EMAILS nascem com INITIAL_BALANCE: é para eles que o seed emite lastro na tesouraria.
 * Os demais entram com saldo 0, senão o ledger teria saldo sem Mock USDC correspondente (RNF-04).
 */
export async function requireAccount(
  req: Request,
  deps: Pick<AppDeps, "db" | "verify" | "config">,
): Promise<{ identity: Identity; account: Account }> {
  const identity = await authenticate(req, deps.verify);
  const email = identity.email?.toLowerCase();
  // Sem lista de permissão: quem confirmou o código enviado ao e-mail entra.
  if (!email) throw new HttpError(403, "acesso_restrito");
  const backed = deps.config.demoEmails.includes(email);
  const account = await createAccount(deps.db, {
    privyUserId: identity.privyUserId,
    email, // sempre minúsculo: é o que reconcile e DEMO_EMAILS comparam (a tela usa o e-mail original)
    initialCents: backed ? deps.config.initialCents : 0n,
  });
  return { identity, account };
}
