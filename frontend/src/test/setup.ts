import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// jsdom does not implement scrolling; the router calls it on navigation.
window.scrollTo = () => {};

afterEach(() => {
  cleanup();

  // The saved language must not leak from one test into the next.
  localStorage.clear();
  document.documentElement.lang = "";
});
