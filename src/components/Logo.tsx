import Image from "next/image";

/** Logo MB + nome do produto. `onBrand`: versão branca, para fundo laranja; `size` em px. */
export function Logo({ onBrand = false, size = 32 }: { onBrand?: boolean; size?: number }) {
  return (
    <span className="brand">
      <Image
        src={onBrand ? "/logo-mb-branco.svg" : "/logo-mb.svg"}
        alt=""
        width={size}
        height={size}
        unoptimized
        priority
      />
      <span>
        <span className="sr-only">MB </span>Wallet Bridge
      </span>
    </span>
  );
}

/** Selo de rede, sempre visível (RNF-01): deixa claro que nada aqui é dinheiro real. */
export function NetworkBadge() {
  return <span className="network-badge">Sepolia testnet</span>;
}
