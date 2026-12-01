const WIDTH = 132;
const HEIGHT = 34;

export default function BalanceSpark({ openBalance, closeBalance, days }) {
  const series = [
    { date: "open", balance: Number(openBalance) || 0 },
    ...(days ?? []).map((day) => ({ date: day.date, balance: Number(day.balance) || 0 })),
  ];
  if (series.length < 2) series.push({ date: "close", balance: Number(closeBalance) || 0 });

  const values = series.map((point) => point.balance);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const up = (Number(closeBalance) || 0) >= (Number(openBalance) || 0);

  const points = series
    .map((point, index) => {
      const x = (index / (series.length - 1)) * WIDTH;
      const y = HEIGHT - ((point.balance - min) / span) * (HEIGHT - 4) - 2;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      className="h-8 w-[132px] shrink-0"
      preserveAspectRatio="none"
      role="img"
      aria-label="Account balance this month"
    >
      <polyline
        points={points}
        fill="none"
        strokeWidth="1.5"
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
        className={up ? "stroke-profit" : "stroke-loss"}
      />
    </svg>
  );
}