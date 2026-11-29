"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Logo, NetworkBadge } from "./Logo";

export type View = "inicio" | "transferir";

type Props = {
  email: string | null;
  view: View;
  canTransfer: boolean;
  onNavigate: (v: View) => void;
  onLogout: () => void;
};

export function AppHeader({ email, view, canTransfer, onNavigate, onLogout }: Props) {
  return (
    <header className="app-header">
      <div className="app-header-inner">
        <Logo size={44} />
        <nav className="nav" aria-label="Principal">
          <button
            type="button"
            aria-current={view === "inicio" ? "page" : undefined}
            onClick={() => onNavigate("inicio")}
          >
            Início
          </button>
          <button
            type="button"
            aria-current={view === "transferir" ? "page" : undefined}
            disabled={!canTransfer}
            title={canTransfer ? undefined : "Ative sua wallet para transferir"}
            onClick={() => onNavigate("transferir")}
          >
            Transferir
          </button>
        </nav>
        <div className="header-right">
          <NetworkBadge />
          <AccountMenu email={email} onLogout={onLogout} />
        </div>
      </div>
    </header>
  );
}

/**
 * Avatar com a inicial do e-mail. Passar o mouse mostra o cartão da conta; clicar fixa o
 * cartão aberto (é o caminho no teclado e no toque). Fecha com Esc ou clique fora.
 */
function AccountMenu({ email, onLogout }: { email: string | null; onLogout: () => void }) {
  const [hover, setHover] = useState(false);
  const [pinned, setPinned] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const open = hover || pinned;

  useEffect(() => {
    if (!open) return;
    function onDown(e: PointerEvent) {
      if (!ref.current?.contains(e.target as Node)) {
        setPinned(false);
        setHover(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setPinned(false);
        setHover(false);
      }
    }
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div
      ref={ref}
      className="account-menu"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      <button
        type="button"
        className="avatar"
        aria-label="Conta"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setPinned((p) => !p)}
      >
        <span aria-hidden="true">{email?.[0] ?? "?"}</span>
      </button>
      <div id={panelId} className="account-popover" hidden={!open}>
        <div className="account-card">
          <span className="muted">Conectado como</span>
          {email && <strong className="account-email">{email}</strong>}
          <button type="button" className="btn-secondary account-logout" onClick={onLogout}>
            Sair
          </button>
        </div>
      </div>
    </div>
  );
}
