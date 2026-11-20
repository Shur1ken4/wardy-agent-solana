// The owner's own wallet on the phone. Two jobs: make the vault the phone's own (so only the owner's fingerprint can
// unfreeze it), and sign that unfreeze. Freezing doesn't need it: Wardy Agent's guard can freeze on its own.
import { useEffect, useState } from "react";
import { createNoopSigner } from "@solana/kit";
import { getInitVaultInstructionAsync, getUnfreezeInstructionAsync } from "../../../../packages/providers/src/solana/vault/index.js";
import { api, type VaultFacts } from "../lib/api";
import type { Connected } from "../lib/seekerWallet";

const USD = 1_000_000n;
const short = (value: string) => `${value.slice(0, 4)}…${value.slice(-4)}`;

export function PhoneWallet({ frozen, onChange }: { frozen: boolean; onChange: (note: { text: string; url?: string }) => void }) {
  const [vault, setVault] = useState<VaultFacts | null>(null);
  const [wallet, setWallet] = useState<Connected | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.vault().then((answer) => setVault(answer.vault), () => setVault(null));
  }, []);

  if (!vault) return null; // Offline: no chain, nothing to sign.
  const owns = wallet !== null && wallet.address === vault.owner;

  const run = async (job: (module: typeof import("../lib/seekerWallet"), connected: Connected) => Promise<void>) => {
    setBusy(true);
    setError(null);
    const module = await import("../lib/seekerWallet");
    try {
      const connected = wallet ?? (await module.connectWallet());
      setWallet(connected);
      await job(module, connected);
    } catch (caught) {
      setError(module.walletError(caught));
    } finally {
      setBusy(false);
    }
  };

  const takeOver = () =>
    run(async (module, connected) => {
      const owner = createNoopSigner(connected.address);
      const instruction = await getInitVaultInstructionAsync({ owner, mint: vault.mint as never, guard: vault.guard as never, perPaymentCap: 5n * USD, dailyCap: 40n * USD });
      const signature = await module.signAndSend(connected, [instruction]);
      const answer = await api.adoptVault(connected.address);
      setVault(answer.vault);
      onChange({ text: "Your phone owns the vault now.", url: `https://explorer.solana.com/tx/${signature}?cluster=devnet` });
    });

  const unfreeze = () =>
    run(async (module, connected) => {
      const instruction = await getUnfreezeInstructionAsync({ owner: createNoopSigner(connected.address) });
      const signature = await module.signAndSend(connected, [instruction]);
      await api.unfreeze();
      onChange({ text: "Unfrozen with your fingerprint.", url: `https://explorer.solana.com/tx/${signature}?cluster=devnet` });
    });

  return (
    <section className="phone-wallet" aria-label="Your wallet">
      {wallet ? (
        <p className="phone-wallet-line">
          <span className="mono">{short(wallet.address)}</span> {owns ? "owns this vault. Only it can unfreeze." : "doesn't own this vault yet."}
        </p>
      ) : (
        <p className="phone-wallet-line">Vault <span className="mono">{short(vault.vault)}</span> on Solana devnet</p>
      )}
      <div className="phone-wallet-actions">
        {!wallet ? (
          <button type="button" className="btn btn-secondary btn-block" disabled={busy} onClick={() => void run(async () => undefined)}>
            Connect your wallet
          </button>
        ) : null}
        {wallet && !owns ? (
          <button type="button" className="btn btn-secondary btn-block" disabled={busy} onClick={() => void takeOver()}>
            Make this phone the owner
          </button>
        ) : null}
        {owns && frozen ? (
          <button type="button" className="btn btn-approve btn-block" disabled={busy} onClick={() => void unfreeze()}>
            Unfreeze with my fingerprint
          </button>
        ) : null}
      </div>
      {error ? <p className="note note-error" role="alert">{error}</p> : null}
    </section>
  );
}
