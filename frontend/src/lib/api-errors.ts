import type { TranslationKey } from "@/i18n/index.ts";

import { ApiError } from "../api/client.ts";

const MESSAGE_BY_CODE: Record<string, TranslationKey> = {
  network_error: "errors.network_error",
  rate_limited: "errors.rate_limited",
  invalid_credentials: "errors.invalid_credentials",
  invalid_password: "errors.invalid_password",
  email_taken: "errors.email_taken",
  invalid_reset_token: "errors.invalid_reset_token",
  invalid_verification_token: "errors.invalid_verification_token",
  mail_unavailable: "errors.mail_unavailable",
  unauthorized: "errors.unauthorized",
  invalid_refresh_token: "errors.invalid_refresh_token",
  validation_error: "errors.validation_error",
  not_found: "errors.not_found",
  wallet_not_found: "errors.wallet_not_found",
  category_not_found: "errors.category_not_found",
  transaction_not_found: "errors.transaction_not_found",
  wallet_archived: "errors.wallet_archived",
  category_exists: "errors.category_exists",
  source_data_immutable: "errors.source_data_immutable",
  transfer_same_transaction: "errors.transfer_same_transaction",
  transfer_same_wallet: "errors.transfer_same_wallet",
  transfer_directions_must_differ: "errors.transfer_directions_must_differ",
  transaction_already_transfer: "errors.transaction_already_transfer",
  transfer_linked: "errors.transfer_linked",
  transaction_changed: "errors.transaction_changed",
  refund_same_transaction: "errors.refund_same_transaction",
  refund_must_be_income: "errors.refund_must_be_income",
  refund_target_must_be_purchase: "errors.refund_target_must_be_purchase",
  refund_currency_mismatch: "errors.refund_currency_mismatch",
  refund_exceeds_purchase: "errors.refund_exceeds_purchase",
  category_kind_mismatch: "errors.category_kind_mismatch",
  wallet_name_taken: "errors.wallet_name_taken",
  balance_out_of_range: "errors.balance_out_of_range",
  split_sum_mismatch: "errors.split_sum_mismatch",
  transaction_is_transfer: "errors.transaction_is_transfer",
  transaction_is_split: "errors.transaction_is_split",
};

export function errorMessageKey(error: unknown): TranslationKey {
  if (!(error instanceof ApiError)) return "errors.unknown";

  const byCode = MESSAGE_BY_CODE[error.code];

  if (byCode) return byCode;

  if (error.code === "invalid_response" || error.status >= 500) return "errors.server";

  return "errors.unknown";
}

const FIELD_MESSAGE: Record<string, TranslationKey> = {
  email: "validation.emailInvalid",
  password: "validation.passwordInvalid",
  new_password: "validation.passwordInvalid",
  current_password: "validation.passwordRequired",
  base_currency: "validation.currencyUnsupported",
  currency: "validation.currencyUnsupported",
  amount: "validation.amountInvalid",
  settlement_amount: "validation.settlementInvalid",
  initial_balance: "validation.balanceInvalid",
  name: "validation.nameInvalid",
  timezone: "validation.timezoneInvalid",
  occurred_at: "validation.dateTooLate",
};

export function fieldErrorKeys(error: unknown): Record<string, TranslationKey> {
  if (!(error instanceof ApiError) || error.code !== "validation_error") return {};

  const result: Record<string, TranslationKey> = {};

  for (const detail of error.details) {
    const field = detail.path.replace(/^body\./, "");

    const key = FIELD_MESSAGE[field];

    if (key) result[field] ??= key;
  }

  return result;
}
