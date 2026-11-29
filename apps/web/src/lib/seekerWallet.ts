// The owner's own wallet on the phone: the Seed Vault on a Seeker, or Phantom or Solflare on Android, through Mobile
// Wallet Adapter. The registration follows Aleksandr's earlier Solana app, seeker-shield. Loaded only when the owner taps
// Connect, so the dashboard never carries it. Every transaction is built here, and the wallet shows it before signing.
import {
  appendTransactionMessageInstructions,
  type Address,
  address,
  compileTransaction,
  createSolanaRpc,
  createTransactionMessage,
  getBase58Decoder,
  getBase64EncodedWireTransaction,
  getTransactionDecoder,
  getTransactionEncoder,
  type Instruction,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
} from "@solana/kit";
import {
  createDefaultAuthorizationCache,
  createDefaultChainSelector,
  createDefaultWalletNotFoundHandler,
  registerMwa,
  SolanaMobileWalletAdapterWalletName,
} from "@solana-mobile/wallet-standard-mobile";
import { getWallets } from "@wallet-standard/app";

type Wallet = ReturnType<ReturnType<typeof getWallets>["get"]>[number];
type WalletAccount = Wallet["accounts"][number];

export const CHAIN = "solana:devnet";
export const RPC_URL = "https://api.devnet.solana.com";

const registered = globalThis as unknown as { __wardyMwa?: boolean };

function register() {
  if (registered.__wardyMwa) return;
  registered.__wardyMwa = true;
  registerMwa({
    appIdentity: { name: "Wardy Agent", uri: window.location.origin, icon: "/icon-192.png" },
    authorizationCache: createDefaultAuthorizationCache(),
    chains: [CHAIN],
    chainSelector: createDefaultChainSelector(),
    onWalletNotFound: createDefaultWalletNotFoundHandler(),
  });
}

type Method = (...args: never[]) => Promise<unknown>;
type Features = Record<string, Record<string, Method> | undefined>;

function method(wallet: Wallet, feature: string, name: string): Method | undefined {
  return (wallet.features as unknown as Features)[feature]?.[name];
}

function usable(wallet: Wallet): boolean {
  const features = wallet.features as unknown as Features;
  return Boolean(features["standard:connect"]) && Boolean(features["solana:signAndSendTransaction"] ?? features["solana:signTransaction"]);
}

/** The Mobile Wallet Adapter wallet first: on a Seeker, that's the Seed Vault. */
export function findWallet(wallets: readonly Wallet[]): Wallet | undefined {
  const ok = wallets.filter(usable);
  return ok.find((wallet) => wallet.name === SolanaMobileWalletAdapterWalletName) ?? ok[0];
}

export interface Connected {
  wallet: Wallet;
  account: WalletAccount;
  address: Address;
}

export async function connectWallet(): Promise<Connected> {
  register();
  const wallet = findWallet(getWallets().get());
  if (!wallet) throw new Error("No Solana wallet found on this phone. Open this in the Wardy Agent app, or in Chrome, on Android.");
  const connect = method(wallet, "standard:connect", "connect");
  if (!connect) throw new Error("This wallet can't connect.");
  const result = (await connect()) as { accounts: readonly WalletAccount[] };
  const account = result.accounts[0] ?? wallet.accounts[0];
  if (!account) throw new Error("The wallet didn't share an account.");
  return { wallet, account, address: address(account.address) };
}

/** Builds one transaction paid by the owner's wallet, asks the wallet to sign it, and sends it. Returns the signature. */
export async function signAndSend(connected: Connected, instructions: Instruction[]): Promise<string> {
  const rpc = createSolanaRpc(RPC_URL);
  const { value: blockhash } = await rpc.getLatestBlockhash({ commitment: "confirmed" }).send();
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayer(connected.address, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(blockhash, m),
    (m) => appendTransactionMessageInstructions(instructions, m),
  );
  const bytes = new Uint8Array(getTransactionEncoder().encode(compileTransaction(message)));
  const signAndSendMethod = method(connected.wallet, "solana:signAndSendTransaction", "signAndSendTransaction");
  if (signAndSendMethod) {
    const [output] = (await signAndSendMethod({ account: connected.account, chain: CHAIN, transaction: bytes } as never)) as { signature: Uint8Array }[];
    if (!output) throw new Error("The wallet didn't return a signature.");
    return getBase58Decoder().decode(output.signature);
  }
  // A wallet that only signs: send it ourselves.
  const signMethod = method(connected.wallet, "solana:signTransaction", "signTransaction");
  if (!signMethod) throw new Error("This wallet can't sign transactions.");
  const [signed] = (await signMethod({ account: connected.account, chain: CHAIN, transaction: bytes } as never)) as { signedTransaction: Uint8Array }[];
  if (!signed) throw new Error("The wallet didn't sign.");
  const transaction = getTransactionDecoder().decode(signed.signedTransaction);
  return rpc.sendTransaction(getBase64EncodedWireTransaction(transaction), { encoding: "base64" }).send();
}

/** Plain words for whatever a wallet throws. */
export function walletError(error: unknown): string {
  const text = String((error as Error)?.message ?? error);
  if (/reject|declin|cancel|denied/i.test(text)) return "You cancelled in your wallet, so nothing changed.";
  if (/no solana wallet|not found/i.test(text)) return "No Solana wallet found on this phone.";
  if (/local network access/i.test(text)) return "The browser blocked the wallet. Allow apps on this device, then try again.";
  if (/timed out/i.test(text)) return "Your wallet didn't open in time. Try again.";
  return text.length < 140 ? text : "Your wallet didn't respond. Try again.";
}
