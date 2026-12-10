import type { Meta, StoryObj } from "@storybook/react-vite";
import { ArrowLeftRight, Wallet } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button.tsx";
import { EmptyState } from "@/components/ui/empty-state.tsx";
import { ErrorBlock, ErrorCard, ErrorLine, WarningNote } from "@/components/ui/error-state.tsx";
import { Input } from "@/components/ui/input.tsx";
import { SkeletonHero, SkeletonRow } from "@/components/ui/skeleton.tsx";

// Every state card of the design (States / MobileStates), in dark and light, wide and narrow.
// The real shared components are used, so a change there shows here.

function States() {
  const { t } = useTranslation();

  return (
    <div className="grid gap-4">
      <EmptyState
        icon={Wallet}
        tone="teal"
        title={t("wallets.emptyTitle")}
        actions={
          <>
            <Button>+ {t("wallets.newWallet")}</Button>

            <Button variant="secondary">{t("wallets.connectMonobank")}</Button>
          </>
        }
      >
        {t("wallets.emptyText")}
      </EmptyState>

      <EmptyState
        icon={ArrowLeftRight}
        tone="indigo"
        title={t("transactions.emptyTitle")}
        actions={
          <>
            <Button>{t("transactions.addShort")}</Button>

            <Button variant="secondary">{t("transactions.importStatement")}</Button>
          </>
        }
      >
        {t("transactions.emptyText")}
      </EmptyState>

      <div className="grid gap-3.5 rounded-22 border border-border bg-card p-6">
        <SkeletonHero />

        <SkeletonRow />

        <SkeletonRow />
      </div>

      <div className="grid gap-3.5 rounded-22 border border-border bg-card p-6">
        <label htmlFor="states-token" className="text-13 font-semibold text-muted-foreground">
          {t("ui.sampleTokenLabel")}
        </label>

        <Input id="states-token" className="h-12" aria-invalid defaultValue="••••••••" />

        <ErrorLine>{t("monobank.errors.invalid_token")}</ErrorLine>

        <Button size="lg">{t("ui.sampleTryAgain")}</Button>
      </div>

      <ErrorBlock title={t("imports.status.failed")}>{t("ui.sampleFileError")}</ErrorBlock>

      <ErrorCard
        title={t("ui.sampleErrorTitle")}
        actions={
          <Button variant="secondary" size="lg">
            {t("ui.sampleRetry")}
          </Button>
        }
      >
        {t("ui.sampleErrorText")}
      </ErrorCard>

      <WarningNote>{t("ui.sampleStaleRate")}</WarningNote>
    </div>
  );
}

function Panel(props: { theme: "dark" | "light"; width: string }) {
  return (
    <div
      data-theme={props.theme}
      className={`${props.width} rounded-24 bg-background p-6 text-foreground`}
    >
      <States />
    </div>
  );
}

const meta = { title: "Components/States" } satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

export const Desktop: Story = {
  render: () => (
    <div className="grid gap-6 p-6">
      <Panel theme="dark" width="w-160" />

      <Panel theme="light" width="w-160" />
    </div>
  ),
};

export const Mobile390: Story = {
  render: () => (
    <div className="flex flex-wrap gap-6 p-6">
      <Panel theme="dark" width="w-97.5" />

      <Panel theme="light" width="w-97.5" />
    </div>
  ),
};
