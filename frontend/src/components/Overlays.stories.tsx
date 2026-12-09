import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button.tsx";
import { ConfirmDialog } from "@/components/ui/confirm-dialog.tsx";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog.tsx";
import { DateRangePicker } from "@/components/ui/calendar.tsx";
import { MultiSelectDropdown } from "@/components/ui/dropdown-panel.tsx";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet.tsx";

// Overlays render in a portal under <body>, so they follow the toolbar's theme
// (the global on <html>), not a panel. Switch Theme in the toolbar to see both.
const meta = { title: "Components/Overlays", parameters: { layout: "padded" } } satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

export const DialogOpen: Story = {
  render: function Render() {
    const { t } = useTranslation();

    return (
      <Dialog defaultOpen>
        <DialogContent>
          <DialogTitle>{t("ui.sampleDeleteTitle")}</DialogTitle>

          <DialogDescription>{t("ui.sampleDeleteText")}</DialogDescription>

          <Button>{t("ui.sampleSave")}</Button>
        </DialogContent>
      </Dialog>
    );
  },
};

function Confirm({
  typed,
  presentation = "dialog",
}: {
  typed: boolean;
  presentation?: "dialog" | "sheet";
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(true);

  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        {t("ui.sampleDeleteAction")}
      </Button>

      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={t("ui.sampleDeleteTitle")}
        description={t("ui.sampleDeleteText")}
        confirmLabel={t("ui.sampleDeleteAction")}
        onConfirm={() => setOpen(false)}
        typedConfirmation={typed}
        presentation={presentation}
      />
    </>
  );
}

export const ConfirmPlain: Story = { render: () => <Confirm typed={false} /> };

export const ConfirmSheet: Story = {
  parameters: { viewport: { defaultViewport: "mobile1" } },
  render: () => <Confirm typed={false} presentation="sheet" />,
};

export const ConfirmSheetTypedWord: Story = {
  render: () => <Confirm typed presentation="sheet" />,
};

export const ConfirmTypedWord: Story = { render: () => <Confirm typed /> };

function Dropdown() {
  const { t } = useTranslation();
  const [values, setValues] = useState<string[]>(["food"]);

  const options = [
    { value: "food", label: "Food", hint: "42" },
    { value: "transport", label: "Transport", hint: "18" },
    { value: "home", label: "Home" },
  ];

  return (
    <div className="flex gap-4">
      <MultiSelectDropdown
        label={t("ui.sampleCategories")}
        options={options}
        values={values}
        onValuesChange={setValues}
      />

      <MultiSelectDropdown
        label={t("ui.sampleCategories")}
        options={options}
        values={[]}
        onValuesChange={() => {}}
        disabled
      />
    </div>
  );
}

export const MultiSelect: Story = { render: () => <Dropdown /> };

function SheetDemo() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(true);

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent>
        <SheetTitle>{t("ui.sampleDeleteTitle")}</SheetTitle>

        <SheetDescription>{t("ui.sampleDeleteText")}</SheetDescription>

        <Button size="lg">{t("ui.sampleSave")}</Button>
      </SheetContent>
    </Sheet>
  );
}

export const SheetOpen: Story = { render: () => <SheetDemo /> };

// A fixed "today" keeps the story and its screenshots the same on every day.
const TODAY = new Date(2026, 11, 9);

export const Calendar: Story = {
  render: () => (
    <div className="grid gap-6 md:grid-cols-2">
      {(["dark", "light"] as const).map((theme) => (
        <div key={theme} data-theme={theme} className="rounded-panel bg-background p-6">
          <DateRangePicker
            today={TODAY}
            value={{ from: new Date(2026, 11, 3), to: new Date(2026, 11, 9) }}
            onApply={() => {}}
          />
        </div>
      ))}
    </div>
  ),
};
