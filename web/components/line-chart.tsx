import { axisTop } from "../lib/progress-model.ts";

/**
 * One count over the rounds, oldest on the left. The axis starts at zero, the
 * last value is written beside its point, and every point says its own value
 * when pointed at. A round with no value leaves a gap in the line. The same
 * numbers are in the table under the charts, so nothing is told by the drawing alone.
 */

// As wide as --chart-width (design-system/tokens.css) in CSS pixels, so one unit here is one pixel on screen.
const W = 300;
const H = 150;
const LEFT = 36;
const RIGHT = 240;
const TOP = 14;
const BOTTOM = 114;

export function LineChart({ name, values, format, when, axisMaximum }: { name: string; values: (number | null)[]; format: (value: number) => string; when: string[]; axisMaximum?: number }) {
  const top = axisMaximum ?? axisTop(Math.max(0, ...values.map((value) => value ?? 0)));
  const x = (index: number) => (values.length === 1 ? (LEFT + RIGHT) / 2 : LEFT + ((RIGHT - LEFT) * index) / (values.length - 1));
  const y = (value: number) => BOTTOM - ((BOTTOM - TOP) * value) / top;

  // The line is cut where a round has no value.
  const runs: string[] = [];
  let run: string[] = [];
  values.forEach((value, index) => {
    if (value === null) {
      if (run.length > 1) runs.push(run.join(" "));
      run = [];
    } else run.push(`${run.length === 0 ? "M" : "L"}${x(index).toFixed(1)} ${y(value).toFixed(1)}`);
  });
  if (run.length > 1) runs.push(run.join(" "));

  const last = values.findLastIndex((value) => value !== null);
  const lastValue = last >= 0 ? values[last] : null;
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${name}, by round. The table below has every value.`}>
      <line className="chart-grid" x1={LEFT} x2={RIGHT} y1={TOP} y2={TOP} />
      <line className="chart-grid" x1={LEFT} x2={RIGHT} y1={BOTTOM} y2={BOTTOM} />
      <text x={LEFT - 8} y={TOP + 4} textAnchor="end">
        {top}
      </text>
      <text x={LEFT - 8} y={BOTTOM + 4} textAnchor="end">
        0
      </text>
      <text x={x(0)} y={BOTTOM + 22} textAnchor="middle">
        1
      </text>
      {values.length > 1 ? (
        <text x={x(values.length - 1)} y={BOTTOM + 22} textAnchor="middle">
          {values.length}
        </text>
      ) : null}
      <text x={(LEFT + RIGHT) / 2} y={H - 2} textAnchor="middle">
        Round
      </text>
      {runs.map((d, index) => (
        <path key={index} className="chart-line" d={d} />
      ))}
      {values.map((value, index) =>
        value === null ? null : (
          <g key={index}>
            <circle className="chart-hit" cx={x(index)} cy={y(value)} r={14}>
              <title>{`Round ${index + 1}, ${when[index] ?? ""}: ${format(value)}`}</title>
            </circle>
            <circle className="chart-dot" cx={x(index)} cy={y(value)} r={4} pointerEvents="none" />
          </g>
        ),
      )}
      {lastValue !== null && lastValue !== undefined ? (
        <text className="chart-value" x={x(last) + 10} y={y(lastValue) + 4}>
          {format(lastValue)}
        </text>
      ) : null}
    </svg>
  );
}
