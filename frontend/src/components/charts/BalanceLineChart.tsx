import { Area, AreaChart, ResponsiveContainer, YAxis } from "recharts";

export interface BalanceLinePoint {
  /** Label for assistive technology and tooltips; not drawn, the chart has no axes. */
  date: string;
  /** Decimal string, as the API returns money. */
  balance: string;
}

/** The dot at the latest value. Recharts calls `dot` for every point; only the last draws. */
function EndDot(props: { cx?: number; cy?: number; index?: number; lastIndex: number }) {
  if (props.index !== props.lastIndex || props.cx === undefined || props.cy === undefined) {
    return <g />;
  }

  return (
    <g>
      <circle cx={props.cx} cy={props.cy} r={7} fill="var(--chart-1)" opacity={0.25} />
      <circle
        cx={props.cx}
        cy={props.cy}
        r={3.5}
        fill="var(--chart-1)"
        stroke="var(--card)"
        strokeWidth={2}
      />
    </g>
  );
}

/**
 * Balance over time: one line with a fading fill and a dot at the end, no
 * axes or grid. The values are geometry only (converted to numbers to place
 * points); the exact amounts belong in the text around the chart.
 */
export function BalanceLineChart(props: {
  series: readonly BalanceLinePoint[];
  /** Accessible description, for example "Balance over the last 30 days". */
  label: string;
  height?: number;
}) {
  const { series, label, height = 160 } = props;

  const plotted = series.map((point) => ({ date: point.date, balance: Number(point.balance) }));

  const gradientId = "balance-line-fill";

  return (
    <figure aria-label={label} className="m-0" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={plotted} margin={{ top: 12, right: 12, bottom: 4, left: 12 }}>
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.35} />
              <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0} />
            </linearGradient>
          </defs>

          {/* Hidden axis only to fit the line to its own range instead of starting at zero. */}
          <YAxis hide domain={["dataMin", "dataMax"]} />

          <Area
            type="monotone"
            dataKey="balance"
            stroke="var(--chart-1)"
            strokeWidth={2.5}
            fill={`url(#${gradientId})`}
            dot={<EndDot lastIndex={plotted.length - 1} />}
            activeDot={false}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </figure>
  );
}
