import { notFound } from "../../shared/errors/app-error.js";

export const transactionNotFound = () => notFound("transaction_not_found", "Transaction not found");
