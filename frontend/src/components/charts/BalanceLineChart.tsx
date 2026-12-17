import { Area, AreaChart, ResponsiveContainer, YAxis } from "recharts";

export interface BalanceLinePoint {
  date: string;
  balance: string;
}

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

export function BalanceLineChart(props: {
  series: readonly BalanceLinePoint[];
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
