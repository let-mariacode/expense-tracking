import type { Meta, StoryObj } from "@storybook/react-vite";
import { balanceSeriesFixture } from "@/mocks/fixtures/index.ts";
import { BalanceLineChart } from "./BalanceLineChart.tsx";

const meta = { title: "Charts/BalanceLineChart", component: BalanceLineChart } satisfies Meta<
  typeof BalanceLineChart
>;

export default meta;

type Story = StoryObj<typeof meta>;

/** The trial chart on the card surface, in both themes. */
export const DarkAndLight: Story = {
  args: { series: balanceSeriesFixture, label: "Balance, last 4 weeks" },
  render: (args) => (
    <div className="grid gap-6 p-6 md:grid-cols-2">
      {(["dark", "light"] as const).map((theme) => (
        <div
          key={theme}
          data-theme={theme}
          className="rounded-panel bg-background p-6 text-foreground"
        >
          <section className="rounded-card border bg-card p-5">
            <p className="text-sm text-muted-foreground">Total balance ({theme})</p>

            <p className="mb-2 text-2xl font-bold tabular-nums">₴ 42 180.50</p>

            <BalanceLineChart {...args} />
          </section>
        </div>
      ))}
    </div>
  ),
};
