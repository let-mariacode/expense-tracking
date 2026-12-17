import { useTranslation } from "react-i18next";

import type { Wallet } from "@/api/schemas.ts";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog.tsx";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet.tsx";

import { WalletForm } from "./WalletForm.tsx";

export function WalletDialog(props: {
  open: boolean;
  onOpenChange(open: boolean): void;
  wallet?: Wallet | undefined;
  asSheet: boolean;
  onCreated?(wallet: Wallet): void;
}) {
  const { t } = useTranslation();

  const title = props.wallet ? t("wallets.editTitle") : t("wallets.newWallet");
  const close = () => props.onOpenChange(false);

  const form = (
    <WalletForm
      key={props.wallet?.id ?? "new"}
      variant="dialog"
      {...(props.wallet ? { wallet: props.wallet } : {})}
      {...(props.onCreated ? { onCreated: props.onCreated } : {})}
      onDone={close}
    />
  );

  if (props.asSheet) {
    return (
      <Sheet open={props.open} onOpenChange={props.onOpenChange}>
        <SheetContent>
          <SheetTitle className="text-20">{title}</SheetTitle>

          <SheetDescription className="sr-only">{title}</SheetDescription>

          {form}
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="max-w-130 gap-5" closeClassName="top-4 right-4 size-11 rounded-12">
        <DialogTitle className="pr-12 text-22 font-extrabold">{title}</DialogTitle>

        <DialogDescription className="sr-only">{title}</DialogDescription>

        {form}
      </DialogContent>
    </Dialog>
  );
}
