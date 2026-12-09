import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState, type ReactNode } from "react";
import { Wallet, ArrowLeftRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button.tsx";
import { Card } from "@/components/ui/card.tsx";
import { Chip } from "@/components/ui/chip.tsx";
import { EmptyState } from "@/components/ui/empty-state.tsx";
import { ErrorCard } from "@/components/ui/error-state.tsx";
import { TextField } from "@/components/ui/input.tsx";
import { ListRow } from "@/components/ui/list-row.tsx";
import { Segmented } from "@/components/ui/segmented.tsx";
import { SkeletonHero, SkeletonRow } from "@/components/ui/skeleton.tsx";

const meta = { title: "Components/Component States" } satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

// Hover, focus and pressed cannot be switched on from outside, so those columns
// add the same classes the real :hover, :focus-visible and :active rules apply.
// The "Live" column is the real component: hover it and tab to it.
const FOCUS = "outline-2 outline-solid outline-offset-2 outline-ring";

const STATES = ["Live", "Hover", "Focus", "Pressed", "Loading", "Disabled"];

function Row(props: { name: string; children: ReactNode }) {
  return (
    <>
      <p className="self-center text-12 text-muted-foreground">{props.name}</p>

      {props.children}
    </>
  );
}

function Grid(props: { columns: string[]; children: ReactNode; align?: "center" | "start" }) {
  return (
    <div
      className={props.align === "start" ? "grid items-start gap-3" : "grid items-center gap-3"}
      style={{ gridTemplateColumns: `6rem repeat(${props.columns.length}, minmax(0, 1fr))` }}
    >
      <span />

      {props.columns.map((state) => (
        <span key={state} className="text-12 text-muted-foreground">
          {state}
        </span>
      ))}

      {props.children}
    </div>
  );
}

function ButtonRows() {
  const { t } = useTranslation();
  const label = t("ui.sampleSave");

  const variants = [
    ["Primary", "default", "brightness-108", "scale-98 brightness-92"],
    ["Secondary", "secondary", "bg-hover-strong", "bg-hover-strong"],
    ["Danger", "destructive", "border-destructive bg-destructive/16", "bg-destructive/16"],
    ["DangerSolid", "dangerSolid", "brightness-108", "scale-98 brightness-92"],
  ] as const;

  return (
    <>
      {variants.map(([name, variant, hover, pressed]) => (
        <Row key={name} name={name}>
          <Button variant={variant}>{label}</Button>
          <Button variant={variant} className={hover}>
            {label}
          </Button>
          <Button variant={variant} className={FOCUS}>
            {label}
          </Button>
          <Button variant={variant} className={pressed}>
            {label}
          </Button>
          <Button variant={variant} loading>
            {label}
          </Button>
          <Button variant={variant} disabled>
            {label}
          </Button>
        </Row>
      ))}

      <Row name="Large">
        <Button size="lg">{label}</Button>
        <Button size="lg" className="brightness-108">
          {label}
        </Button>
        <Button size="lg" className={FOCUS}>
          {label}
        </Button>
        <Button size="lg" className="scale-98 brightness-92">
          {label}
        </Button>
        <Button size="lg" loading>
          {label}
        </Button>
        <Button size="lg" disabled>
          {label}
        </Button>
      </Row>
    </>
  );
}

function FieldRows() {
  const { t } = useTranslation();
  const label = t("ui.sampleLabel");

  return (
    <Grid align="start" columns={["Live", "Hover", "Focus", "Error", "Disabled"]}>
      <Row name="Input">
        <TextField label={label} defaultValue="Coffee" />
        <TextField label={label} defaultValue="Coffee" className="border-border-hover" />
        <TextField
          label={label}
          defaultValue="Coffee"
          className="border-ring ring-3 ring-accent-from/20"
        />
        <TextField label={label} defaultValue="" error={t("ui.sampleFieldError")} />
        <TextField label={label} defaultValue="Coffee" disabled />
      </Row>
    </Grid>
  );
}

function ChipRows() {
  return (
    <Grid columns={["Live", "Hover", "Focus", "Selected", "Disabled"]}>
      <Row name="Chip">
        <Chip>Food</Chip>
        <Chip className="border-border-hover bg-hover-soft text-foreground">Food</Chip>
        <Chip className={FOCUS}>Food</Chip>
        <Chip variant="selected">Food</Chip>
        <Chip disabled>Food</Chip>
      </Row>
    </Grid>
  );
}

function MiscRows() {
  const { t } = useTranslation();
  const [mode, setMode] = useState("expenses");

  const options = [
    { value: "expenses", label: "Expenses" },
    { value: "income", label: "Income" },
  ];

  return (
    <div className="grid gap-6">
      <div className="grid max-w-80 gap-3">
        <p className="text-12 text-muted-foreground">Segmented</p>

        <Segmented value={mode} onValueChange={setMode} options={options} aria-label="Mode" />
      </div>

      <div className="grid max-w-80 gap-1">
        <p className="text-12 text-muted-foreground">ListRow: normal, hover, selected, focus</p>

        <ListRow>{t("ui.sampleCategories")}</ListRow>
        <ListRow className="bg-row-hover">{t("ui.sampleCategories")}</ListRow>
        <ListRow selected>{t("ui.sampleCategories")}</ListRow>
        <ListRow className={FOCUS}>{t("ui.sampleCategories")}</ListRow>
      </div>

      <Card className="max-w-80">Card</Card>

      <div className="grid max-w-md gap-3">
        <p className="text-12 text-muted-foreground">Skeleton</p>

        <SkeletonHero />
        <SkeletonRow />
        <SkeletonRow />
      </div>

      <div className="grid max-w-md gap-3">
        <EmptyState
          icon={Wallet}
          tone="teal"
          title={t("ui.sampleEmptyWalletsTitle")}
          actions={
            <>
              <Button>{t("ui.sampleSave")}</Button>
              <Button variant="secondary">{t("ui.cancel")}</Button>
            </>
          }
        >
          {t("ui.sampleEmptyWalletsText")}
        </EmptyState>

        <EmptyState
          icon={ArrowLeftRight}
          tone="indigo"
          title={t("ui.sampleEmptyTransactionsTitle")}
        >
          {t("ui.sampleEmptyTransactionsText")}
        </EmptyState>

        <ErrorCard
          title={t("ui.sampleErrorTitle")}
          actions={<Button variant="secondary">{t("ui.sampleRetry")}</Button>}
        >
          {t("ui.sampleErrorText")}
        </ErrorCard>
      </div>
    </div>
  );
}

function Panel({ theme }: { theme: "dark" | "light" }) {
  return (
    <div data-theme={theme} className="grid gap-8 rounded-panel bg-background p-6 text-foreground">
      <h2 className="text-14 font-extrabold capitalize">{theme} theme</h2>

      <Grid columns={STATES}>
        <ButtonRows />
      </Grid>

      <FieldRows />

      <ChipRows />

      <MiscRows />
    </div>
  );
}

export const ComponentStates: Story = {
  render: () => (
    <div className="grid gap-6 p-6">
      <Panel theme="dark" />

      <Panel theme="light" />
    </div>
  ),
};
