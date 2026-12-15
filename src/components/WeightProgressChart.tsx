import { useState } from 'react';
import { type GestureResponderEvent, type LayoutChangeEvent, StyleSheet, View } from 'react-native';
import Svg, { Circle, G, Line, Path } from 'react-native-svg';

import { AppText } from '@/components/AppText';
import { formatWeight, lbsToKg, type UnitSystem } from '@/lib/units';
import { nearestPoint, type Progress, readout, xFor, yFor } from '@/lib/weightProgress';
import { spacing, useAppTheme } from '@/theme';

const HEIGHT = 180;
/** Room around the plot so points on the edges aren't clipped. */
const INSET = 8;
const POINT_RADIUS = 5;
/** How strongly each joined run is shaded down to the baseline. */
const FILL_OPACITY = 0.14;
/** The Y-axis label column, also kept clear under the X labels so they line up with the plot. */
const Y_LABEL_WIDTH = 64;

const shortDay = (day: string) =>
  new Date(`${day}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

type Props = {
  /** From `buildProgress`, with at least one point. */
  progress: Progress;
  units: UnitSystem;
};

/**
 * The Weight Progress chart (#40), drawn with react-native-svg. A point per recorded
 * Day; lines only between Days next to each other on the calendar, so a missing Day is
 * empty space (#39 D1). Tap or drag to select the nearest point; its Day and Daily
 * average appear in the row above (#39 D6). Screen readers get one summary instead.
 */
export function WeightProgressChart({ progress, units }: Props) {
  const { colors } = useAppTheme();
  const [width, setWidth] = useState(0);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);

  const { points, segments, startDay, endDay, yMin, yMax, summary } = progress;
  // A deleted Day can't stay selected: derive the selection from the current points.
  const selected = points.find((p) => p.day === selectedDay) ?? null;

  if (startDay === null || endDay === null || yMin === null || yMax === null) return null;

  const plotWidth = Math.max(0, width - INSET * 2);
  const plotHeight = HEIGHT - INSET * 2;
  const x = (day: string) => INSET + xFor(day, startDay, endDay, plotWidth);
  const y = (value: number) => INSET + yFor(value, yMin, yMax, plotHeight);

  const select = (event: GestureResponderEvent) => {
    const point = nearestPoint(points, event.nativeEvent.locationX - INSET, startDay, endDay, plotWidth);
    if (point) setSelectedDay(point.day);
  };

  // Axis values are in display units; formatWeight takes kg and does the rounding.
  const axisLabel = (value: number) => {
    const w = formatWeight(units === 'metric' ? value : lbsToKg(value), units);
    return w ? `${w.value} ${w.unit}` : '';
  };
  const selectedText = selected ? readout(selected, units) : null;

  return (
    <View style={styles.container}>
      <AppText
        variant="small"
        tone={selectedText ? 'text' : 'muted'}
        accessibilityLabel={selectedText?.spoken}
        style={styles.readout}
      >
        {selectedText?.text ?? 'Tap the chart to see a Day'}
      </AppText>

      <View style={styles.row}>
        <View
          style={styles.plot}
          onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
          accessible
          accessibilityRole="image"
          accessibilityLabel={summary}
        >
          {width > 0 ? (
            <Svg width={width} height={HEIGHT}>
              <Line
                x1={INSET}
                x2={width - INSET}
                y1={INSET}
                y2={INSET}
                stroke={colors.border}
                strokeWidth={1}
              />
              <Line
                x1={INSET}
                x2={width - INSET}
                y1={HEIGHT - INSET}
                y2={HEIGHT - INSET}
                stroke={colors.border}
                strokeWidth={1}
              />
              {selected ? (
                <Line
                  x1={x(selected.day)}
                  x2={x(selected.day)}
                  y1={INSET}
                  y2={HEIGHT - INSET}
                  stroke={colors.chart}
                  strokeOpacity={0.6}
                  strokeWidth={1}
                  strokeDasharray="3 3"
                />
              ) : null}
              {segments.map((run) => {
                const line = run.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(p.day)} ${y(p.value)}`).join(' ');
                const baseline = HEIGHT - INSET;
                // Shading stops at the run's ends, so a gap stays empty too.
                const area = `${line} L${x(run[run.length - 1].day)} ${baseline} L${x(run[0].day)} ${baseline} Z`;
                return (
                  <G key={run[0].day}>
                    <Path d={area} fill={colors.chart} fillOpacity={FILL_OPACITY} />
                    <Path
                      d={line}
                      stroke={colors.chart}
                      strokeWidth={3}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      fill="none"
                    />
                  </G>
                );
              })}
              {points.map((p) => (
                <Circle
                  key={p.day}
                  cx={x(p.day)}
                  cy={y(p.value)}
                  r={POINT_RADIUS}
                  fill={colors.chart}
                  stroke={colors.background}
                  strokeWidth={2}
                />
              ))}
              {selected ? (
                <Circle
                  cx={x(selected.day)}
                  cy={y(selected.value)}
                  r={POINT_RADIUS + 4}
                  stroke={colors.chart}
                  strokeWidth={2}
                  fill="none"
                />
              ) : null}
            </Svg>
          ) : null}
          {/* Touch layer: the built-in responder system, so no gesture library is needed.
              Vertical scrolling can still take over (termination is allowed). */}
          <View
            style={StyleSheet.absoluteFill}
            onStartShouldSetResponder={() => true}
            onMoveShouldSetResponder={() => true}
            onResponderTerminationRequest={() => true}
            onResponderGrant={select}
            onResponderMove={select}
          />
        </View>

        <View style={styles.yLabels} aria-hidden>
          <AppText variant="small" tone="muted">
            {axisLabel(yMax)}
          </AppText>
          <AppText variant="small" tone="muted">
            {axisLabel(yMin)}
          </AppText>
        </View>
      </View>

      <View style={[styles.xLabels, startDay === endDay && styles.xLabelsSingle]} aria-hidden>
        <AppText variant="small" tone="muted">
          {shortDay(startDay)}
        </AppText>
        {startDay !== endDay ? (
          <AppText variant="small" tone="muted">
            {shortDay(endDay)}
          </AppText>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: spacing.xs },
  readout: { minHeight: 19 },
  row: { flexDirection: 'row', gap: spacing.sm },
  plot: { flex: 1, height: HEIGHT },
  yLabels: { width: Y_LABEL_WIDTH, height: HEIGHT, justifyContent: 'space-between' },
  xLabels: { flexDirection: 'row', justifyContent: 'space-between', marginRight: Y_LABEL_WIDTH + spacing.sm },
  xLabelsSingle: { justifyContent: 'center' },
});
