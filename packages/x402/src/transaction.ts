// Building and checking the x402 "exact" transaction on Solana. The buyer side signs as the token owner and leaves the
// fee payer's signature empty; the seller side checks the layout, co-signs as fee payer and sends.
import {

  type Address,
  address,
  appendTransactionMessageInstructions,
  compileTransaction,
  createNoopSigner,
  createTransactionMessage,
  getBase64Decoder,
  getBase64Encoder,
  getCompiledTransactionMessageDecoder,
  getTransactionDecoder,
  getTransactionEncoder,
  type Instruction,
  type KeyPairSigner,
  partiallySignTransaction,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  type Transaction,
} from "@solana/kit";
import { findAssociatedTokenPda, getTransferCheckedInstruction, TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";
import { COMPUTE_BUDGET_PROGRAM, MEMO_PROGRAM, type PaymentRequirements } from "./protocol.js";

export const COMPUTE_UNIT_LIMIT = 200_000;
/** Microlamports per CU. The spec caps it at 5 lamports per CU; we use the smallest useful price. */
export const COMPUTE_UNIT_PRICE = 1n;

function u32(value: number): Uint8Array {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setUint32(0, value, true);
  return bytes;
}

function u64(value: bigint): Uint8Array {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setBigUint64(0, value, true);
  return bytes;
}

export function setComputeUnitLimit(units: number): Instruction {
  return { programAddress: address(COMPUTE_BUDGET_PROGRAM), data: new Uint8Array([2, ...u32(units)]) };
}

export function setComputeUnitPrice(microLamports: bigint): Instruction {
  return { programAddress: address(COMPUTE_BUDGET_PROGRAM), data: new Uint8Array([3, ...u64(microLamports)]) };
}

export function memo(text: string): Instruction {
  return { programAddress: address(MEMO_PROGRAM), data: new TextEncoder().encode(text) };
}

function randomMemo(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * The buyer's half: one TransferChecked of exactly `amount` from the payer's token account to payTo's, signed by the
 * payer. The fee payer is the seller's facilitator and signs last.
 */
export async function buildExactPayment(
  requirement: PaymentRequirements,
  payer: KeyPairSigner,
  blockhash: { blockhash: string; lastValidBlockHeight: bigint },
  decimals = 6,
): Promise<string> {
  const feePayer = requirement.extra?.feePayer;
  if (typeof feePayer !== "string") throw new Error("The seller named no fee payer (extra.feePayer).");
  const mint = address(requirement.asset);
  const [source] = await findAssociatedTokenPda({ mint, owner: payer.address, tokenProgram: TOKEN_PROGRAM_ADDRESS });
  const [destination] = await findAssociatedTokenPda({ mint, owner: address(requirement.payTo), tokenProgram: TOKEN_PROGRAM_ADDRESS });
  const memoText = typeof requirement.extra?.memo === "string" ? requirement.extra.memo : randomMemo();
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(createNoopSigner(address(feePayer)), m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(blockhash as never, m),
    (m) =>
      appendTransactionMessageInstructions(
        [
          setComputeUnitLimit(COMPUTE_UNIT_LIMIT),
          setComputeUnitPrice(COMPUTE_UNIT_PRICE),
          getTransferCheckedInstruction({ source, mint, destination, authority: payer, amount: BigInt(requirement.amount), decimals }),
          memo(memoText),
        ],
        m,
      ),
  );
  const unsigned = compileTransaction(message);
  const signed = await partiallySignTransaction([payer.keyPair], unsigned);
  return getBase64Decoder().decode(getTransactionEncoder().encode(signed));
}

export interface CheckedPayment {
  transaction: Transaction;
  payer: Address;
  amount: bigint;
}

/** The seller's check, before co-signing. Throws with the spec's reason when the layout or the transfer is wrong. */
export async function checkExactPayment(transactionBase64: string, requirement: PaymentRequirements): Promise<CheckedPayment> {
  const transaction = getTransactionDecoder().decode(getBase64Encoder().encode(transactionBase64));
  const decoded = getCompiledTransactionMessageDecoder().decode(transaction.messageBytes);
  // Legacy or v0 only: that's what the exact scheme describes.
  if (!("instructions" in decoded)) throw new Error("invalid_exact_svm_payload_transaction_version");
  const message = decoded;
  const keys = message.staticAccounts;
  const feePayer = requirement.extra?.feePayer;
  if (keys[0] !== feePayer) throw new Error("invalid_exact_svm_payload_fee_payer");
  const instructions = message.instructions;
  if (instructions.length < 3 || instructions.length > 7) throw new Error("invalid_exact_svm_payload_instruction_count");
  const program = (index: number) => keys[instructions[index]?.programAddressIndex ?? -1];
  if (program(0) !== COMPUTE_BUDGET_PROGRAM || program(1) !== COMPUTE_BUDGET_PROGRAM) throw new Error("invalid_exact_svm_payload_compute_budget");
  if (program(2) !== TOKEN_PROGRAM_ADDRESS) throw new Error("invalid_exact_svm_payload_no_transfer");
  for (const instruction of instructions) {
    if ((instruction.accountIndices ?? []).includes(0)) throw new Error("invalid_exact_svm_payload_transaction_fee_payer_included_in_instruction_accounts");
  }
  const transfer = instructions[2];
  const data = transfer?.data ?? new Uint8Array();
  // TransferChecked: discriminator 12, u64 amount, u8 decimals. Accounts: source, mint, destination, authority.
  if (data[0] !== 12) throw new Error("invalid_exact_svm_payload_not_transfer_checked");
  const amount = new DataView(data.buffer, data.byteOffset + 1, 8).getBigUint64(0, true);
  const [sourceIndex, mintIndex, destinationIndex, authorityIndex] = transfer?.accountIndices ?? [];
  const mint = keys[mintIndex ?? -1];
  const destination = keys[destinationIndex ?? -1];
  const authority = keys[authorityIndex ?? -1];
  if (mint !== requirement.asset) throw new Error("invalid_exact_svm_payload_mint");
  const [expected] = await findAssociatedTokenPda({ mint: address(requirement.asset), owner: address(requirement.payTo), tokenProgram: TOKEN_PROGRAM_ADDRESS });
  if (destination !== expected) throw new Error("invalid_exact_svm_payload_recipient");
  if (amount < BigInt(requirement.amount)) throw new Error("invalid_exact_svm_payload_amount");
  if (!authority || keys[sourceIndex ?? -1] === undefined) throw new Error("invalid_exact_svm_payload_source");
  const hasMemo = instructions.slice(3).some((_, index) => program(index + 3) === MEMO_PROGRAM);
  if (!hasMemo) throw new Error("invalid_exact_svm_payload_memo");
  if (typeof requirement.extra?.memo === "string") {
    const memos = instructions.filter((_, index) => program(index) === MEMO_PROGRAM).map((instruction) => new TextDecoder().decode(new Uint8Array(instruction.data ?? [])));
    if (!memos.includes(requirement.extra.memo)) throw new Error("invalid_exact_svm_payload_memo_mismatch");
  }
  return { transaction, payer: authority, amount };
}
