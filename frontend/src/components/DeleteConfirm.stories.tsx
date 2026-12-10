import type { Meta, StoryObj } from "@storybook/react-vite";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ConfirmDialog } from "@/components/ui/confirm-dialog.tsx";

// The delete confirmation of the design, in its two variants: a transaction (plain) and a wallet
// (the word is typed). On mobile the same content is a bottom sheet. The page theme is set on <html>
// because the dialog is portalled to the body.

function Demo(props: {
  theme: "dark" | "light";
  kind: "transaction" | "wallet";
  presentation: "dialog" | "sheet";
}) {
  const { t } = useTranslation();

  const [open, setOpen] = useState(true);

  useEffect(() => {
    const html = document.documentElement;
    const before = html.dataset["theme"];

    html.dataset["theme"] = props.theme;

    return () => {
      if (before === undefined) delete html.dataset["theme"];
      else html.dataset["theme"] = before;
    };
  }, [props.theme]);

  const wallet = props.kind === "wallet";

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={setOpen}
      presentation={props.presentation}
      title={t(wallet ? "ui.sampleWalletTitle" : "ui.sampleTransactionTitle")}
      description={t(wallet ? "ui.sampleWalletText" : "ui.sampleTransactionText")}
      confirmLabel={t(wallet ? "ui.sampleDeleteWallet" : "ui.sampleDelete")}
      typedConfirmation={wallet}
      onConfirm={() => undefined}
    />
  );
}

const meta = { title: "Components/DeleteConfirm" } satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

export const TransactionDark: Story = {
  render: () => <Demo theme="dark" kind="transaction" presentation="dialog" />,
};

export const TransactionLight: Story = {
  render: () => <Demo theme="light" kind="transaction" presentation="dialog" />,
};

export const WalletTypedDark: Story = {
  render: () => <Demo theme="dark" kind="wallet" presentation="dialog" />,
};

export const WalletTypedLight: Story = {
  render: () => <Demo theme="light" kind="wallet" presentation="dialog" />,
};

export const WalletMobileSheet: Story = {
  render: () => <Demo theme="dark" kind="wallet" presentation="sheet" />,
};
