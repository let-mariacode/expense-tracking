import { useTranslation } from "react-i18next";
import type { Category, Transaction } from "@/api/schemas.ts";
import type { ShellLayout } from "@/app/layouts/use-layout.ts";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog.tsx";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet.tsx";
import { SplitEditor } from "./SplitEditor.tsx";

/** The split editor in a dialog, or a bottom sheet on mobile. */
export function SplitDialog(props: {
  /** The purchase being divided; the dialog is closed while it is undefined. */
  transaction: Transaction | undefined;
  categories: readonly Category[];
  layout: ShellLayout;
  onClose(): void;
}) {
  const { t } = useTranslation();
  const { transaction } = props;

  const editor = transaction ? (
    // A fresh editor for every purchase and every saved version of its parts.
    <SplitEditor
      key={`${transaction.id}:${transaction.splits.map((part) => part.id).join(",")}`}
      transaction={transaction}
      categories={props.categories}
      onDone={props.onClose}
    />
  ) : null;

  if (props.layout === "mobile") {
    return (
      <Sheet open={transaction !== undefined} onOpenChange={(open) => !open && props.onClose()}>
        <SheetContent>
          <SheetTitle>{t("splits.title")}</SheetTitle>

          <SheetDescription className="sr-only">{t("splits.title")}</SheetDescription>

          {editor}
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <Dialog open={transaction !== undefined} onOpenChange={(open) => !open && props.onClose()}>
      <DialogContent className="max-w-140 gap-5" closeClassName="top-4 right-4 size-11 rounded-12">
        <DialogTitle className="pr-12 text-22 font-extrabold tracking-brand">
          {t("splits.title")}
        </DialogTitle>

        <DialogDescription className="sr-only">{t("splits.title")}</DialogDescription>

        {editor}
      </DialogContent>
    </Dialog>
  );
}
