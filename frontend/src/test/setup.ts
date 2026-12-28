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

if (expect.getState().testPath?.includes("/src/app/")) {
  await Promise.all(
    Object.values(import.meta.glob("../features/*/*Page.tsx")).map((load) => load()),
  );
}
