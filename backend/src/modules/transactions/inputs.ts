export interface NewTransactionInput {
  walletId: string;
  amount: string;
  currency?: string | undefined;
  settlementAmount?: string | undefined;
  description: string;
  categoryId?: string | null | undefined;
  occurredAt?: Date | undefined;
}

export interface NewTransferInput {
  fromWalletId: string;
  toWalletId: string;
  amount: string;
  receivedAmount?: string | undefined;
  description: string;
  occurredAt?: Date | undefined;
}

export interface TransactionChanges {
  walletId?: string | undefined;
  amount?: string | undefined;
  currency?: string | undefined;
  settlementAmount?: string | undefined;
  description?: string | undefined;
  merchantName?: string | null | undefined;
  categoryId?: string | null | undefined;
  occurredAt?: Date | undefined;
  refundOf?: string | null | undefined;
}
