import type { LlmConfig } from "../../app/config/env.js";
import { createFakeClassifier, type CategoryClassifier } from "./classifier.js";
import { createGeminiClassifier } from "./gemini.js";

/** Undefined (no model layer) when disabled. */
export function createClassifier(config: LlmConfig): CategoryClassifier | undefined {
  if (config.mode === "fake") return createFakeClassifier();

  if (config.mode === "gemini" && config.apiKey) {
    return createGeminiClassifier({ apiKey: config.apiKey, model: config.model });
  }

  return undefined;
}
