import { useState } from 'react';
import { type GestureResponderEvent, type LayoutChangeEvent, StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, G, Line, LinearGradient, Path, Stop } from 'react-native-svg';

import { AppText } from '@/components/AppText';
import { formatWeight, lbsToKg, type UnitSystem } from '@/lib/units';
import { nearestPoint, type Progress, xFor, yFor } from '@/lib/weightProgress';
import { spacing, useAppTheme } from '@/theme';

export const CHART_HEIGHT = 168;
/** Room around the plot so the selected halo isn't clipped at the edges. */
const INSET_X = 12;
/** Space above the top gridline for its value label. */
const INSET_TOP = 22;
const INSET_BOTTOM = 10;
/** Gridline labels sit just above their line. */
const LABEL_OFFSET = 17;
/** Above this many points, plain dots are hidden; the line, latest and selected stay. */
const DOT_LIMIT = 31;
const GRADIENT_ID = 'weightProgressFill';

const shortDay = (day: string) =>
  new Date(`${day}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

type Props = {
  /** From `buildProgress`, with at least one point. */
  progress: Progress;
  units: UnitSystem;
  /** The Day highlighted on the chart: the one the insight row shows. */
  shownDay: string | null;
  onSelect: (day: string) => void;
};

/**
 * The Weight Progress plot (#40), drawn with react-native-svg. Display only: the card
 * owns which Day is selected. A point per recorded Day; lines and their shading only
 * between Days next to each other on the calendar, so a missing Day is empty space
 * (#39 D1). Screen readers get the range summary instead of the graphic.
 */
export function WeightProgressChart({ progress, units, shownDay, onSelect }: Props) {
  const { colors } = useAppTheme();
  const [width, setWidth] = useState(0);
  const { points, segments, startDay, endDay, yMin, yMax, summary } = progress;
  if (startDay === null || endDay === null || yMin === null || yMax === null) return null;

  const plotWidth = Math.max(0, width - INSET_X * 2);
  const plotHeight = CHART_HEIGHT - INSET_TOP - INSET_BOTTOM;
  const baseline = CHART_HEIGHT - INSET_BOTTOM;
  const x = (day: string) => INSET_X + xFor(day, startDay, endDay, plotWidth);
  const y = (value: number) => INSET_TOP + yFor(value, yMin, yMax, plotHeight);

  // Axis values are in display units; formatWeight takes kg and does the rounding.
  const axisLabel = (value: number) => {
    const w = formatWeight(units === 'metric' ? value : lbsToKg(value), units);
    return w ? `${w.value} ${w.unit}` : '';
  };
  const gridlines = [yMax, (yMin + yMax) / 2, yMin];
  const labelled = [yMax, yMin];

  const select = (event: GestureResponderEvent) => {
    const point = nearestPoint(points, event.nativeEvent.locationX - INSET_X, startDay, endDay, plotWidth);
    if (point) onSelect(point.day);
  };

  const shown = points.find((p) => p.day === shownDay) ?? null;
  const latest = points[points.length - 1];
  const showDots = points.length <= DOT_LIMIT;

  return (
    <View style={styles.container}>
      <View
        style={styles.plot}
        onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
        accessible
        accessibilityRole="image"
        accessibilityLabel={summary}
      >
        {width > 0 ? (
          <Svg width={width} height={CHART_HEIGHT}>
            <Defs>
              <LinearGradient id={GRADIENT_ID} x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={colors.chart} stopOpacity={0.28} />
                <Stop offset="1" stopColor={colors.chart} stopOpacity={0} />
              </LinearGradient>
            </Defs>

            {gridlines.map((value, i) => (
              <Line
                key={i}
                x1={INSET_X}
                x2={width - INSET_X}
                y1={y(value)}
                y2={y(value)}
                stroke={colors.border}
                strokeWidth={1}
                strokeDasharray="2 4"
              />
            ))}

            {shown ? (
              <Line
                x1={x(shown.day)}
                x2={x(shown.day)}
                y1={INSET_TOP}
                y2={baseline}
                stroke={colors.chart}
                strokeOpacity={0.45}
                strokeWidth={1}
              />
            ) : null}

            {segments.map((run) => {
              const line = run.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(p.day)} ${y(p.value)}`).join(' ');
              // Shading stops at the run's ends, so a gap stays empty too.
              const area = `${line} L${x(run[run.length - 1].day)} ${baseline} L${x(run[0].day)} ${baseline} Z`;
              return (
                <G key={run[0].day}>
                  <Path d={area} fill={`url(#${GRADIENT_ID})`} />
                  <Path
                    d={line}
                    stroke={colors.chart}
                    strokeWidth={2.5}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    fill="none"
                  />
                </G>
              );
            })}

            {points.map((p) =>
              showDots || p === latest ? (
                <Circle
                  key={p.day}
                  cx={x(p.day)}
                  cy={y(p.value)}
                  r={p === latest ? 4.5 : 3.5}
                  fill={colors.chart}
                  stroke={colors.surface}
                  strokeWidth={2}
                />
              ) : null,
            )}

            {shown ? (
              <G>
                <Circle cx={x(shown.day)} cy={y(shown.value)} r={12} fill={colors.chart} fillOpacity={0.18} />
                <Circle
                  cx={x(shown.day)}
                  cy={y(shown.value)}
                  r={5.5}
                  fill={colors.chart}
                  stroke={colors.surface}
                  strokeWidth={2.5}
                />
              </G>
            ) : null}
          </Svg>
        ) : null}

        {/* Gridline values sit on the plot, above their lines, so the axes line up. */}
        {width > 0
          ? labelled.map((value, i) => (
              <AppText
                key={i}
                variant="small"
                tone="muted"
                aria-hidden
                style={[styles.gridLabel, { top: y(value) - LABEL_OFFSET }]}
              >
                {axisLabel(value)}
              </AppText>
            ))
          : null}

        {/* Touch layer, using the built-in responder system. It claims a touch only when it
            starts (a tap), never mid-move, so a vertical swipe that starts elsewhere always
            scrolls Form; a drag that began here keeps selecting until scrolling takes over. */}
        <View
          style={StyleSheet.absoluteFill}
          onStartShouldSetResponder={() => true}
          onMoveShouldSetResponder={() => false}
          onResponderTerminationRequest={() => true}
          onResponderGrant={select}
          onResponderMove={select}
        />
      </View>

      <View style={[styles.xLabels, startDay === endDay && styles.xLabelsSingle]} aria-hidden>
        <AppText variant="small" tone="muted" style={styles.axisText}>
          {shortDay(startDay)}
        </AppText>
        {startDay !== endDay ? (
          <AppText variant="small" tone="muted" style={styles.axisText}>
            {shortDay(endDay)}
          </AppText>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: spacing.xs },
  plot: { height: CHART_HEIGHT },
  gridLabel: { position: 'absolute', left: INSET_X, fontSize: 11, lineHeight: 15 },
  axisText: { fontSize: 11, lineHeight: 15 },
  xLabels: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: INSET_X },
  xLabelsSingle: { justifyContent: 'center' },
});
