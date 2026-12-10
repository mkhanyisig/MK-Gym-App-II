import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/AppText';
import { formatDate } from '@/lib/format';
import { formatWeight, type UnitSystem } from '@/lib/units';
import { recordedTime, type DailyWeight, type WeighIn } from '@/lib/weighIns';
import { spacing, type ThemeColors, useThemedStyles } from '@/theme';

type Props = {
  day: DailyWeight;
  units: UnitSystem;
  isToday: boolean;
  /** Its Weigh-ins are listed (only matters with two or more). */
  expanded: boolean;
  onToggle: () => void;
  /** The Weigh-in being edited in the form above, if any. */
  editingId: string | null;
  disabled: boolean;
  onEdit: (weighIn: WeighIn) => void;
  onDelete: (weighIn: WeighIn) => void;
};

/**
 * One recorded Day in the history: its Daily average, and "avg of N" when it has two or
 * more Weigh-ins. A single Weigh-in is edited or deleted from the Day row itself;
 * several expand into a list, each with its own Edit and Delete.
 */
export function WeighInDay({
  day,
  units,
  isToday,
  expanded,
  onToggle,
  editingId,
  disabled,
  onEdit,
  onDelete,
}: Props) {
  const styles = useThemedStyles(makeStyles);
  const average = formatWeight(day.averageKg, units);
  const date = formatDate(day.day);
  const single = day.count === 1 ? day.weighIns[0] : null;
  const singleTime = single ? recordedTime(single) : null;
  const spokenDay = `${isToday ? 'Today, ' : ''}${date}, ${
    single ? (average?.spoken ?? '') : `average ${average?.spoken ?? ''} of ${day.count} weigh-ins`
  }`;

  return (
    <View style={styles.day}>
      <View style={[styles.row, single && editingId === single.id && styles.rowEditing]}>
        <View style={styles.details} accessible accessibilityLabel={spokenDay}>
          <AppText variant="small" tone="muted">
            {isToday ? `Today · ${date}` : date}
            {singleTime ? ` · ${singleTime}` : ''}
          </AppText>
          <AppText style={styles.weight}>
            {average?.value} {average?.unit}
            {single ? null : (
              <AppText variant="small" tone="muted">
                {`  avg of ${day.count}`}
              </AppText>
            )}
          </AppText>
        </View>
        {single ? (
          <Actions
            spoken={spokenDay}
            disabled={disabled}
            onEdit={() => onEdit(single)}
            onDelete={() => onDelete(single)}
          />
        ) : (
          <Pressable
            onPress={onToggle}
            accessibilityRole="button"
            accessibilityState={{ expanded }}
            accessibilityLabel={`${expanded ? 'Hide' : 'Show'} the ${day.count} weigh-ins for ${date}`}
            style={({ pressed }) => [styles.action, pressed && styles.pressed]}
          >
            <AppText variant="label" tone="highlight">
              {expanded ? 'Hide' : `Show ${day.count}`}
            </AppText>
          </Pressable>
        )}
      </View>

      {!single && expanded
        ? day.weighIns.map((weighIn) => {
            const weight = formatWeight(weighIn.weightKg, units);
            const time = recordedTime(weighIn) ?? 'Time not recorded';
            const spoken = `${date}, ${time}, ${weight?.spoken ?? ''}`;
            return (
              <View
                key={weighIn.id}
                style={[styles.row, styles.nested, editingId === weighIn.id && styles.rowEditing]}
              >
                <View style={styles.details} accessible accessibilityLabel={spoken}>
                  <AppText variant="small" tone="muted">
                    {time}
                  </AppText>
                  <AppText>
                    {weight?.value} {weight?.unit}
                  </AppText>
                </View>
                <Actions
                  spoken={spoken}
                  disabled={disabled}
                  onEdit={() => onEdit(weighIn)}
                  onDelete={() => onDelete(weighIn)}
                />
              </View>
            );
          })
        : null}
    </View>
  );
}

/** Edit and Delete for one Weigh-in. */
function Actions({
  spoken,
  disabled,
  onEdit,
  onDelete,
}: {
  spoken: string;
  disabled: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.actions}>
      <Pressable
        onPress={onEdit}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={`Edit weigh-in: ${spoken}`}
        style={({ pressed }) => [styles.action, pressed && styles.pressed, disabled && styles.disabled]}
      >
        <AppText variant="label" tone="highlight">
          Edit
        </AppText>
      </Pressable>
      <Pressable
        onPress={onDelete}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={`Delete weigh-in: ${spoken}`}
        style={({ pressed }) => [styles.action, pressed && styles.pressed, disabled && styles.disabled]}
      >
        <AppText variant="label" style={styles.deleteLabel}>
          Delete
        </AppText>
      </Pressable>
    </View>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    day: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.border },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
      paddingVertical: spacing.sm,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: 'transparent',
    },
    // The Weigh-ins of an expanded Day, indented under it.
    nested: { paddingLeft: spacing.md, paddingVertical: spacing.xs },
    rowEditing: { borderBottomColor: c.highlight },
    details: { flexShrink: 1, gap: 2 },
    weight: { fontSize: 18, lineHeight: 24 },
    actions: { flexDirection: 'row' },
    // 44pt-tall tap targets without making the row look heavy.
    action: { minHeight: 44, minWidth: 44, justifyContent: 'center', paddingHorizontal: spacing.sm },
    deleteLabel: { color: c.danger },
    pressed: { opacity: 0.6 },
    disabled: { opacity: 0.4 },
  });
