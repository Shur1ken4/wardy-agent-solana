#!/usr/bin/env bash
# `npm run program:mutants`: proves the fuzz test has teeth. It breaks the vault program on purpose, one rule at a
# time, rebuilds it and runs the fuzz test, which must fail every time. Then it puts the real source back and rebuilds.
# Needs the Solana toolchain, CLI 4.3 or later (see README, "On Solana devnet"). Takes a few minutes.
set -euo pipefail
cd "$(dirname "$0")/.."
SRC=programs/wardy_vault/src/lib.rs
BACKUP=$(mktemp)
cp "$SRC" "$BACKUP"
build() { npm run -s program:sbf >/dev/null 2>&1; }
restore() { cp "$BACKUP" "$SRC"; build || true; rm -f "$BACKUP"; }
trap restore EXIT

missed=0
mutant() {
  local name=$1 from=$2 to=$3
  cp "$BACKUP" "$SRC"
  FROM="$from" TO="$to" node -e '
    const fs = require("node:fs"); const s = fs.readFileSync(process.argv[1], "utf8");
    if (s.split(process.env.FROM).length !== 2) { console.error("mutation not found: " + process.env.FROM); process.exit(2); }
    fs.writeFileSync(process.argv[1], s.replace(process.env.FROM, process.env.TO));' "$SRC"
  build
  if npx vitest run packages/providers/test/vaultFuzz.test.ts >/dev/null 2>&1; then
    echo "MISSED  $name"; missed=$((missed + 1))
  else
    echo "caught  $name"
  fi
}

mutant "the owner pays past the caps after the lock" $'        if locked {\n            spend_within_caps(vault, amount)?;\n        }' ""
mutant "a locked vault withdraws anywhere" "Some(lock) => require!(to == lock.recovery, WardyError::NotRecovery)," "Some(_lock) => {}"
mutant "no daily cap" "    require!(spent <= vault.daily_cap, WardyError::OverDailyCap);" ""
mutant "the guard can be swapped after the lock" $'                guard == vault.guard\n                    && per_payment_cap' "per_payment_cap"
mutant "flagged payees are paid" $'        require_not_flagged(&ctx.accounts.flag)?;\n' ""
mutant "the guard pays while frozen" $'        require!(!vault.frozen, WardyError::Frozen);\n        require_not_flagged' "        require_not_flagged"
mutant "an unlocked vault withdraws anywhere" "None => require!(to == ctx.accounts.owner.key(), WardyError::NotOwner)," "None => {}"
mutant "anyone can freeze" "            who == vault.owner || who == vault.guard," "            true,"

if [ "$missed" -gt 0 ]; then echo "$missed broken program(s) passed the fuzz test."; exit 1; fi
echo "The fuzz test caught all 8 broken programs."
