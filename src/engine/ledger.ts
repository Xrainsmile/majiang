export type TxKind =
  | 'zimo'
  | 'dianpao'
  | 'gang_zhigang'
  | 'gang_bugang'
  | 'gang_angang'
  | 'transfer'
  | 'huazhu'
  | 'chadajiao'
  | 'tuishui';

export interface Tx {
  readonly from: number;
  readonly to: number;
  readonly amount: number;
  readonly kind: TxKind;
}

export const GANG_KINDS: readonly TxKind[] = ['gang_zhigang', 'gang_bugang', 'gang_angang'];

/** 本局流水账：任何结算都记为 from → to，保证四家净和恒为 0 */
export class Ledger {
  readonly txs: Tx[] = [];
  readonly balance: number[];
  /** false = 只维护余额、不记录流水（AI 推演用，省内存与拷贝） */
  private readonly record: boolean;

  constructor(seats = 4, record = true) {
    this.balance = new Array<number>(seats).fill(0);
    this.record = record;
  }

  pay(from: number, to: number, amount: number, kind: TxKind): void {
    if (amount === 0 || from === to) return;
    if (this.record) this.txs.push({ from, to, amount, kind });
    this.balance[from] -= amount;
    this.balance[to] += amount;
  }

  get sum(): number {
    return this.balance.reduce((acc, v) => acc + v, 0);
  }

  clone(record = true): Ledger {
    const copy = new Ledger(this.balance.length, record);
    if (record) for (const tx of this.txs) copy.txs.push({ ...tx });
    for (let i = 0; i < this.balance.length; i += 1) copy.balance[i] = this.balance[i];
    return copy;
  }
}
