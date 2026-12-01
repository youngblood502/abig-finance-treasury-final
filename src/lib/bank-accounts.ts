import { normalizeAccountNumber, revealNumber, type NumberState } from "./account-numbers";
import type { Tx } from "./db";
import { WorkflowError } from "./errors";

// Vendor bank accounts (ABIG-PMS Phase 3, migration 20261128000000_vendor_bank_accounts). A supplier or a person may have several bank accounts; each has a stable
// identity across its versions, one current version, and an active or inactive status for the whole account. The database decides who may do what and keeps
// every version; this file reads the accounts and makes the one check only the application can make: the same number twice among a payee's active accounts
// (the numbers are encrypted, so the database cannot compare them).

export type PayeeType = "SUPPLIER" | "PERSON";
export interface BankAccountRow {
  account_id: string; detail_id: string; version: number; bank_id: string | null; bank_name: string | null; bank_name_am: string | null; branch_name_en: string | null; branch_name_am: string | null;
  account_holder: string | null; account_last4: string | null; number_state: NumberState; is_active: boolean; status: string | null; created_by: string; created_at: Date;
  deactivated_at: Date | null; deactivation_reason: string | null; versions: string;
}
export interface BankOption { id: string; name: string; name_am: string | null }

const LIST: Record<PayeeType, string> = { SUPPLIER: "SELECT * FROM supplier_bank_accounts_of($1)", PERSON: "SELECT * FROM person_bank_accounts_of($1)" };
/** Every bank account of a payee: its current version and its status. Phase 4 chooses among the active ones. */
export const bankAccountsOf = (tx: Tx, type: PayeeType, payee: string) => tx.q<BankAccountRow>(LIST[type], [payee]);
/** The banks of the registry a new account is chosen from. One without an Amharic name is shown and refused by the database, with what to do. */
export const bankOptions = (tx: Tx) => tx.q<BankOption>("SELECT id, name, name_am FROM banks WHERE is_active ORDER BY name");

/**
 * Refuses a number that is already one of the payee's active accounts (decision 7), other than `except` (the account being corrected). Under the payee's lock, which the
 * database takes again when the version is written in the same transaction, so two entries at once are compared one after the other. Warnings across payees are the
 * database's, as before.
 */
export async function assertNotDuplicate(tx: Tx, type: PayeeType, payee: string, number: string, except: string | null = null): Promise<void> {
  await tx.q("SELECT bank_account_lock($1,$2)", [type, payee]);
  const wanted = normalizeAccountNumber(number);
  for (const a of await bankAccountsOf(tx, type, payee)) {
    if (!a.is_active || a.account_id === except) continue;
    const n = await revealNumber(tx, type === "SUPPLIER" ? "supplier" : "person", a.detail_id);
    if (n !== null && normalizeAccountNumber(n) === wanted)
      throw new WorkflowError(409, `This number is already one of this ${type === "SUPPLIER" ? "supplier" : "person"}'s active bank accounts (${a.bank_name} ••••${a.account_last4}). Correct that account instead.`);
  }
}

/** An account in words, for lists and dialogs: bank, masked number and holder. */
export const accountLabel = (a: Pick<BankAccountRow, "bank_name" | "account_last4" | "account_holder">) => `${a.bank_name ?? "Bank"} ••••${a.account_last4 ?? ""}${a.account_holder ? `, ${a.account_holder}` : ""}`;
