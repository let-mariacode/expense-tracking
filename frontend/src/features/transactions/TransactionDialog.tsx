import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { Transaction } from "@/api/schemas.ts";
import { useApi } from "@/app/api-context.ts";
import { useLayout } from "@/app/layouts/use-layout.ts";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog.tsx";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet.tsx";
import { categoriesQueryOptions } from "@/features/categories/queries.ts";
import { walletsQueryOptions } from "@/features/wallets/queries.ts";
import { TransactionForm } from "./TransactionForm.tsx";

interface TransactionDialogApi {
  openAdd(): void;
  openEdit(transaction: Transaction): void;
}

const TransactionDialogContext = createContext<TransactionDialogApi>({
  openAdd: () => undefined,
  openEdit: () => undefined,
});

/** Open the add or edit dialog from anywhere inside the signed-in layout. */
export function useTransactionDialog(): TransactionDialogApi {
  return useContext(TransactionDialogContext);
}

type Target = { kind: "add" } | { kind: "edit"; transaction: Transaction };

/**
 * Owns the one add/edit dialog (a bottom sheet on mobile) so the page header,
 * the detail panel and the mobile "+" button all open the same form.
 */
export function TransactionDialogProvider({ children }: { children: ReactNode }) {
  const api = useApi();
  const { t } = useTranslation();
  const layout = useLayout();
  // The target stays while the dialog fades out, so it does not flash an empty "new" form.
  const [target, setTarget] = useState<Target>();
  const [open, setOpen] = useState(false);

  const wallets = useQuery({ ...walletsQueryOptions(api), enabled: open });
  const categories = useQuery({ ...categoriesQueryOptions(api), enabled: open });

  const value = useMemo<TransactionDialogApi>(
    () => ({
      openAdd: () => {
        setTarget({ kind: "add" });
        setOpen(true);
      },
      openEdit: (transaction) => {
        setTarget({ kind: "edit", transaction });
        setOpen(true);
      },
    }),
    [],
  );

  const editing = target?.kind === "edit" ? target.transaction : undefined;
  const title = editing ? t("transactions.dialog.editTitle") : t("transactions.dialog.addTitle");
  const close = () => setOpen(false);

  // The edited transaction's own wallet stays selectable even when archived.
  const choosable = (wallets.data ?? []).filter(
    (wallet) => !wallet.archived || wallet.id === editing?.wallet_id,
  );

  const body =
    wallets.data && categories.data ? (
      choosable.length === 0 ? (
        <p className="text-14">
          {t("transactions.needWallet")}{" "}
          <Link to="/wallets" onClick={close} className="font-bold text-accent-text underline">
            {t("transactions.goToWallets")}
          </Link>
        </p>
      ) : (
        <TransactionForm
          // A fresh form for every target, so nothing carries over between them.
          key={editing?.id ?? "new"}
          wallets={choosable}
          categories={categories.data}
          {...(editing ? { transaction: editing } : {})}
          onDone={close}
        />
      )
    ) : (
      <output className="block text-14 text-muted-foreground">{t("transactions.loading")}</output>
    );

  return (
    <TransactionDialogContext value={value}>
      {children}

      {layout === "mobile" ? (
        <Sheet open={open} onOpenChange={(next) => !next && close()}>
          <SheetContent>
            <SheetTitle>{title}</SheetTitle>

            <SheetDescription className="sr-only">{title}</SheetDescription>

            {body}
          </SheetContent>
        </Sheet>
      ) : (
        <Dialog open={open} onOpenChange={(next) => !next && close()}>
          <DialogContent
            className="max-w-140 gap-5"
            closeClassName="top-4 right-4 size-11 rounded-12"
          >
            <DialogTitle className="pr-12 text-22 font-extrabold tracking-brand">
              {title}
            </DialogTitle>

            <DialogDescription className="sr-only">{title}</DialogDescription>

            {body}
          </DialogContent>
        </Dialog>
      )}
    </TransactionDialogContext>
  );
}
