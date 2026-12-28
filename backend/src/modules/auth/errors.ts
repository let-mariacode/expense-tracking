import { AppError } from "../../shared/errors/app-error.js";

export const emailTaken = () =>
  new AppError(409, "email_taken", "An account with this email already exists");

export const invalidPassword = () =>
  new AppError(403, "invalid_password", "The current password is not correct");
