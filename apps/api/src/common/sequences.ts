import { q1 } from './db';

export const SEQ = {
  invoice: { key: 'invoice', prefix: 'INV-' },
  return: { key: 'return', prefix: 'RET-' },
  creditNote: { key: 'credit_note', prefix: 'CN-' },
  payment: { key: 'payment', prefix: 'RCV-' },
  settlement: { key: 'settlement', prefix: 'STL-' },
  journal: { key: 'journal', prefix: 'JE-' },
  receipt: { key: 'receipt', prefix: 'GRN-' },
  load: { key: 'load', prefix: 'LOD-' },
  unload: { key: 'unload', prefix: 'ULD-' },
  transfer: { key: 'transfer', prefix: 'TRF-' },
  adjustment: { key: 'adjustment', prefix: 'ADJ-' },
  damage_writeoff: { key: 'damage_writeoff', prefix: 'DMG-' },
  purchase_return: { key: 'purchase_return', prefix: 'PRT-' },
  supplierPayment: { key: 'supplier_payment', prefix: 'PAY-' },
  expense: { key: 'expense', prefix: 'EXP-' },
  moneyTransfer: { key: 'money_transfer', prefix: 'TRN-' },
  advance: { key: 'employee_advance', prefix: 'ADV-' },
  payroll: { key: 'payroll', prefix: 'PRL-' },
  order: { key: 'sales_order', prefix: 'SO-' },
} as const;

export type SeqDef = (typeof SEQ)[keyof typeof SEQ];

/** الرقم التالي — القفل على صف التسلسل يضمن عدم التكرار وعدم وجود فجوات داخل نفس المعاملة */
export async function nextNumber(s: SeqDef): Promise<string> {
  const row = await q1<{ prefix: string; v: string }>(
    `INSERT INTO doc_sequences(tenant_id, key, prefix, next_value) VALUES (app_tenant_id(), $1, $2, 2)
     ON CONFLICT (tenant_id, key) DO UPDATE SET next_value = doc_sequences.next_value + 1
     RETURNING prefix, (next_value - 1)::text AS v`,
    [s.key, s.prefix],
  );
  return `${row!.prefix}${row!.v.padStart(6, '0')}`;
}
