import React from 'react';
import { TrendingUp } from 'lucide-react';
import type { WeekDayInfo } from '../../services/habit.service';
import type { Habit, HabitCompletion } from '../../types';

interface WeeklyProgressGraphProps {
  days: WeekDayInfo[];
  visibleHabits: Habit[];
  completions: HabitCompletion[];
}

export function WeeklyProgressGraph({
  days,
  visibleHabits,
  completions,
}: WeeklyProgressGraphProps) {
  const visibleHabitIds = new Set(visibleHabits.map((h) => h.id));
  const validCompletions = completions.filter((c) => visibleHabitIds.has(c.habit_id));

  const habitCount = visibleHabits.length;
  const totalPossible = habitCount * 7;

  // Count distinct completed habits per day (safeguard against duplicates)
  const dailyCounts = days.map((day) => {
    const doneForDay = new Set(
      validCompletions
        .filter((c) => c.completed_date === day.iso)
        .map((c) => c.habit_id)
    );
    return {
      day,
      count: doneForDay.size,
      pct: habitCount > 0 ? Math.round((doneForDay.size / habitCount) * 100) : 0,
    };
  });

  const totalCompleted = dailyCounts.reduce((sum, d) => sum + d.count, 0);
  const overallPct =
    totalPossible > 0 ? Math.round((totalCompleted / totalPossible) * 100) : 0;

  const activeDaysCount = dailyCounts.filter((d) => d.count > 0).length;
  const bestDay = dailyCounts.reduce(
    (best, cur) => (cur.count > best.count ? cur : best),
    dailyCounts[0]
  );

  // Trend summary comparing second half of week (Thu-Sun) vs first half (Mon-Wed)
  const firstHalfAvg =
    (dailyCounts[0].count + dailyCounts[1].count + dailyCounts[2].count) / 3;
  const secondHalfAvg =
    (dailyCounts[3].count +
      dailyCounts[4].count +
      dailyCounts[5].count +
      dailyCounts[6].count) /
    4;

  const trendLabel =
    totalCompleted === 0
      ? 'No entries yet this week'
      : bestDay && bestDay.count > 0
      ? `Peak: ${bestDay.day.dayShort} (${bestDay.count}/${habitCount}) · ${
          secondHalfAvg >= firstHalfAvg ? 'Steady / rising' : 'Strong start'
        }`
      : `${activeDaysCount}/7 active days`;

  // Responsive SVG chart geometry
  const svgW = 560;
  const svgH = 156;
  const padLeft = 26;
  const padRight = 18;
  const padTop = 22;
  const padBottom = 26;
  const plotW = svgW - padLeft - padRight;
  const plotH = svgH - padTop - padBottom;
  const colStep = plotW / 7;
  const maxScale = Math.max(habitCount, 1);

  const points = dailyCounts.map((d, idx) => {
    const ratio = Math.min(1, d.count / maxScale);
    const cx = padLeft + colStep * idx + colStep / 2;
    const cy = padTop + plotH - ratio * plotH;
    const barH = Math.max(d.count > 0 ? 6 : 2, ratio * plotH);
    const barW = Math.min(28, colStep * 0.44);
    return {
      ...d,
      cx,
      cy,
      barX: cx - barW / 2,
      barY: padTop + plotH - barH,
      barW,
      barH,
    };
  });

  const polylinePoints = points.map((p) => `${p.cx},${p.cy}`).join(' ');
  const areaPoints =
    points.length > 0
      ? `${points[0].cx},${padTop + plotH} ${polylinePoints} ${
          points[points.length - 1].cx
        },${padTop + plotH}`
      : '';

  return (
    <section className="hb-graph-section" aria-label="Weekly Habit Progress Graph">
      <div className="hb-graph-header">
        <div>
          <h2 className="hb-section-heading">
            <TrendingUp size={16} />
            <span>Weekly Progress</span>
          </h2>
          <p className="hb-graph-sub">{trendLabel}</p>
        </div>

        <div className="hb-graph-metrics">
          <div className="hb-metric-item">
            <span className="hb-metric-value">{overallPct}%</span>
            <span className="hb-metric-label">Completion</span>
          </div>
          <span className="hb-metric-sep" aria-hidden="true" />
          <div className="hb-metric-item">
            <span className="hb-metric-value">
              {totalCompleted} / {totalPossible}
            </span>
            <span className="hb-metric-label">Entries done</span>
          </div>
          <span className="hb-metric-sep" aria-hidden="true" />
          <div className="hb-metric-item">
            <span className="hb-metric-value">{activeDaysCount}/7</span>
            <span className="hb-metric-label">Active days</span>
          </div>
        </div>
      </div>

      {habitCount === 0 ? (
        <div className="hb-graph-empty">
          Add a habit above to track daily completion trends across the week.
        </div>
      ) : (
        <div className="hb-svg-wrap">
          <svg
            viewBox={`0 0 ${svgW} ${svgH}`}
            className="hb-progress-svg"
            role="img"
            aria-label={`Daily habit completions from Monday to Sunday: ${dailyCounts
              .map((d) => `${d.day.dayShort} ${d.count}`)
              .join(', ')}`}
          >
            {/* Subtle horizontal notebook guidelines */}
            {[0, 0.5, 1].map((level) => {
              const y = padTop + plotH - level * plotH;
              const labelVal = Math.round(level * maxScale);
              return (
                <g key={level}>
                  <line
                    x1={padLeft}
                    y1={y}
                    x2={svgW - padRight}
                    y2={y}
                    className="hb-grid-line"
                  />
                  <text x={padLeft - 6} y={y + 3} className="hb-axis-label" textAnchor="end">
                    {labelVal}
                  </text>
                </g>
              );
            })}

            {/* Soft shaded area under the trend line */}
            {areaPoints && <polygon points={areaPoints} className="hb-trend-area" />}

            {/* Daily completion bars */}
            {points.map((p) => (
              <rect
                key={`bar-${p.day.iso}`}
                x={p.barX}
                y={p.barY}
                width={p.barW}
                height={p.barH}
                rx={5}
                className={`hb-day-bar${p.day.isToday ? ' today' : ''}${
                  p.count === 0 ? ' zero' : ''
                }`}
              >
                <title>
                  {p.day.dayFull}: {p.count} / {habitCount} ({p.pct}%)
                </title>
              </rect>
            ))}

            {/* Daily completion trend polyline */}
            {polylinePoints && (
              <polyline
                fill="none"
                points={polylinePoints}
                className="hb-trend-line"
              />
            )}

            {/* Data point markers, count labels, and day labels */}
            {points.map((p) => (
              <g key={`pt-${p.day.iso}`}>
                <circle
                  cx={p.cx}
                  cy={p.cy}
                  r={p.day.isToday ? 4.5 : 3.5}
                  className={`hb-trend-dot${p.day.isToday ? ' today' : ''}${
                    p.count > 0 ? ' active' : ''
                  }`}
                />
                <text x={p.cx} y={p.cy - 9} textAnchor="middle" className="hb-point-val">
                  {p.count}
                </text>
                <text
                  x={p.cx}
                  y={svgH - 7}
                  textAnchor="middle"
                  className={`hb-day-axis${p.day.isToday ? ' today' : ''}`}
                >
                  {p.day.dayShort}
                </text>
              </g>
            ))}
          </svg>
        </div>
      )}
    </section>
  );
}
