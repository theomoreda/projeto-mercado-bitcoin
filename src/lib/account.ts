import type { Account } from "../db/schema.ts";
import { authenticate, type Identity } from "./auth.ts";
import type { AppDeps } from "./deps.ts";
import { HttpError } from "./http.ts";
import { createAccount } from "./ledger.ts";

/** Autentica e devolve a conta demo, criando-a no primeiro acesso de qualquer e-mail verificado pelo Privy. */
export async function requireAccount(
  req: Request,
  deps: Pick<AppDeps, "db" | "verify" | "config">,
): Promise<{ identity: Identity; account: Account }> {
  const identity = await authenticate(req, deps.verify);
  const email = identity.email?.toLowerCase();
  // Sem lista de permissão: quem confirmou o código enviado ao e-mail entra.
  if (!email) throw new HttpError(403, "acesso_restrito");
  const account = await createAccount(deps.db, {
    privyUserId: identity.privyUserId,
    email, // sempre minúsculo: é o que reconcile e DEMO_EMAILS comparam (a tela usa o e-mail original)
    initialCents: deps.config.initialCents,
  });
  return { identity, account };
}
