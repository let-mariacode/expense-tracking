import { cleanup } from "@testing-library/react";
import { afterEach, expect } from "vitest";

import "@testing-library/jest-dom/vitest";

window.scrollTo = () => {};

Element.prototype.setPointerCapture = () => {};
Element.prototype.releasePointerCapture = () => {};

afterEach(() => {
  cleanup();

  localStorage.clear();
  document.documentElement.lang = "";
});

// The router loads each page on demand. Transforming one in the middle of a test would eat its
// timeout, so the screen tests load them up front.
if (expect.getState().testPath?.includes("/src/app/")) {
  await Promise.all(
    Object.values(import.meta.glob("../features/*/*Page.tsx")).map((load) => load()),
  );
}
