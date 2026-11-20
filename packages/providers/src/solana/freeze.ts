// Freezing the vault on Solana itself. The guard (Wardy Agent) can freeze; only the owner can unfreeze. A frozen vault
// refuses every payment in the program, whatever the server thinks.
import { address, type KeyPairSigner } from "@solana/kit";
import { type Cluster, connect, explorerTx, programErrorName, type SolanaConnection } from "./client.js";
import { fetchMaybeVault, findVaultPda, getFreezeInstruction, getUnfreezeInstructionAsync } from "./vault/index.js";

export interface ChainFreezeResult {
  frozen: boolean;
  txHash?: string;
  url?: string;
  /** Set when the chain wasn't changed, and why. */
  note?: string;
}

export class VaultFreezer {
  private readonly connection: SolanaConnection;

  constructor(
    private readonly options: { rpcUrl: string; cluster: Cluster; owner: string; guard: KeyPairSigner; ownerKey?: KeyPairSigner; connection?: SolanaConnection },
  ) {
    this.connection = options.connection ?? connect(options.rpcUrl);
  }

  /** After the owner's phone takes over the vault, only that phone can unfreeze it. */
  setOwner(owner: string, ownerKey?: KeyPairSigner): void {
    this.options.owner = owner;
    this.options.ownerKey = ownerKey;
  }

  async isFrozen(): Promise<boolean | null> {
    const [vault] = await findVaultPda({ owner: address(this.options.owner) });
    const state = await fetchMaybeVault(this.connection.rpc, vault);
    return state.exists ? state.data.frozen : null;
  }

  /** Never throws: the server's own freeze already stands, and this says whether the chain followed. */
  async set(frozen: boolean): Promise<ChainFreezeResult> {
    try {
      const [vault] = await findVaultPda({ owner: address(this.options.owner) });
      const current = await this.isFrozen();
      if (current === null) return { frozen, note: "No vault on chain." };
      if (current === frozen) return { frozen, note: frozen ? "Already frozen on chain." : "Already open on chain." };
      let signature: string;
      if (frozen) {
        signature = await this.connection.send(this.options.guard, [getFreezeInstruction({ signer: this.options.guard, vault })]);
      } else {
        // Only the owner can unfreeze. The devnet demo holds the demo owner's key; a real owner signs on their phone.
        if (!this.options.ownerKey) return { frozen: true, note: "Only the owner's wallet can unfreeze the vault on chain." };
        signature = await this.connection.send(this.options.ownerKey, [await getUnfreezeInstructionAsync({ owner: this.options.ownerKey })]);
      }
      return { frozen, txHash: signature, url: explorerTx(signature, this.options.cluster) };
    } catch (error) {
      return { frozen, note: `The chain didn't change: ${programErrorName(error) ?? (error as Error).message}` };
    }
  }
}
