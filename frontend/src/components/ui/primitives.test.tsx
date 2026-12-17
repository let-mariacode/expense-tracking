import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import { describe, expect, it, vi } from "vitest";

import { createI18n } from "@/i18n/index.ts";

import { presetRange } from "./calendar.tsx";
import { ConfirmDialog } from "./confirm-dialog.tsx";

const day = (iso: string) => new Date(`${iso}T00:00:00`);

describe("presetRange", () => {
  const today = day("2026-12-09");

  it("this month runs from the 1st to today", () => {
    expect(presetRange("thisMonth", today)).toEqual({ from: day("2026-12-01"), to: today });
  });

  it("last month is the whole previous month", () => {
    expect(presetRange("lastMonth", today)).toEqual({
      from: day("2026-11-01"),
      to: day("2026-11-30"),
    });
  });

  it("3 months starts two months before the current one", () => {
    expect(presetRange("threeMonths", today).from).toEqual(day("2026-10-01"));
  });

  it("year runs from 1 January to today", () => {
    expect(presetRange("year", today)).toEqual({ from: day("2026-01-01"), to: today });
  });
});

function setup(presentation: "dialog" | "sheet") {
  const onConfirm = vi.fn();

  render(
    <I18nextProvider i18n={createI18n("en")}>
      <ConfirmDialog
        open
        onOpenChange={() => {}}
        title="Delete?"
        description="Gone for good."
        confirmLabel="Delete"
        onConfirm={onConfirm}
        typedConfirmation
        presentation={presentation}
      />
    </I18nextProvider>,
  );

  return onConfirm;
}

describe("ConfirmDialog with a typed word", () => {
  it.each(["dialog", "sheet"] as const)(
    "%s: enables Delete only after the exact word",
    async (kind) => {
      const user = userEvent.setup();
      const onConfirm = setup(kind);
      const button = screen.getByRole("button", { name: "Delete" });

      expect(button).toBeDisabled();
      expect(screen.queryByRole("alert")).toBeNull();

      await user.type(screen.getByLabelText("Confirmation"), "DEL");

      expect(button).toBeDisabled();
      expect(screen.getByRole("alert")).toBeInTheDocument();

      await user.type(screen.getByLabelText("Confirmation"), "ETE");

      expect(button).toBeEnabled();

      await user.click(button);

      expect(onConfirm).toHaveBeenCalledOnce();
    },
  );
});
