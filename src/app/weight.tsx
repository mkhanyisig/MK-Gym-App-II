import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { AppButton } from '@/components/AppButton';
import { AppText } from '@/components/AppText';
import { EmptyState } from '@/components/EmptyState';
import { Rule } from '@/components/Rule';
import { Screen } from '@/components/Screen';
import { SectionHeader } from '@/components/SectionHeader';
import { WeighInDay } from '@/components/WeighInDay';
import { WeightForm } from '@/components/WeightForm';
import { WeighInError } from '@/db/weighIns';
import { useNow } from '@/hooks/useNow';
import { useProfile } from '@/hooks/useProfile';
import { useWeighIns } from '@/hooks/useWeighIns';
import { confirm } from '@/lib/confirm';
import { formatDate } from '@/lib/format';
import { formatWeight } from '@/lib/units';
import { entryUnitFor, sameDisplayedWeight, todayKey } from '@/lib/weight';
import { recordedTime, type WeighIn } from '@/lib/weighIns';
import { spacing, type ThemeColors, useAppTheme, useThemedStyles } from '@/theme';

type Feedback = { kind: 'success' | 'error'; message: string } | null;

/** A user-facing message for a failed write. Never claims success. */
function failureMessage(error: unknown, action: string): string {
  if (error instanceof WeighInError) return error.message;
  return `Couldn’t ${action}. Nothing was changed — please try again.`;
}

/** "Tue, Dec 9, 2026 · 7:42 AM", or just the date when the time wasn't recorded. */
const whenLabel = (weighIn: WeighIn) => {
  const time = recordedTime(weighIn);
  return time ? `${formatDate(weighIn.day)} · ${time}` : formatDate(weighIn.day);
};

/**
 * Log Weigh-ins and review recent Days. Saving always adds a Weigh-in (nothing is
 * replaced); each Day shows its Daily average, and a Weigh-in can have its weight
 * corrected or be deleted (#36 decisions 1 and 2).
 */
export default function WeightScreen() {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useAppTheme();
  const { profile } = useProfile();
  const units = profile.units;
  const { days, loading, error, refresh, addWeighIn, updateWeighInWeight, removeWeighIn } = useWeighIns();

  const today = todayKey(useNow());
  const todayDay = days.find((d) => d.day === today) ?? null;
  const [editing, setEditing] = useState<WeighIn | null>(null);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);
  // Bumped after each added Weigh-in, so the input clears for the next one.
  const [added, setAdded] = useState(0);
  /** "74.8 kg" / "165 lbs" in the user's units. */
  const label = (kg: number) => {
    const weight = formatWeight(kg, units);
    return weight ? `${weight.value} ${weight.unit}` : '';
  };

  function toggle(day: string) {
    setExpanded((current) => {
      const next = new Set(current);
      if (!next.delete(day)) next.add(day);
      return next;
    });
  }

  async function save(weightKg: number) {
    setFeedback(null);
    if (editing && sameDisplayedWeight(weightKg, editing.weightKg, units)) {
      setEditing(null);
      setFeedback({ kind: 'success', message: `No change — still ${label(editing.weightKg)}.` });
      return;
    }

    setSaving(true);
    try {
      if (editing) {
        await updateWeighInWeight(editing.id, weightKg);
        setEditing(null);
        setFeedback({
          kind: 'success',
          message: `Updated the weigh-in on ${whenLabel(editing)} to ${label(weightKg)}.`,
        });
      } else {
        await addWeighIn({ weightKg, entryUnit: entryUnitFor(units) });
        setAdded((n) => n + 1);
        setFeedback({ kind: 'success', message: `Added ${label(weightKg)} for today.` });
      }
    } catch (e) {
      setFeedback({ kind: 'error', message: failureMessage(e, 'save your weigh-in') });
    } finally {
      setSaving(false);
    }
  }

  async function remove(weighIn: WeighIn) {
    const lastOfDay = days.find((d) => d.day === weighIn.day)?.count === 1;
    const ok = await confirm({
      title: 'Delete this weigh-in?',
      message: `${whenLabel(weighIn)}: ${label(weighIn.weightKg)}.${
        lastOfDay ? ` ${formatDate(weighIn.day)} will have no weigh-ins.` : ''
      } This can’t be undone.`,
      confirmLabel: 'Delete',
      destructive: true,
    });
    if (!ok) return;

    setSaving(true);
    setFeedback(null);
    try {
      await removeWeighIn(weighIn.id);
      if (editing?.id === weighIn.id) setEditing(null);
      setFeedback({ kind: 'success', message: `Deleted the weigh-in on ${whenLabel(weighIn)}.` });
    } catch (e) {
      setFeedback({ kind: 'error', message: failureMessage(e, 'delete that weigh-in') });
    } finally {
      setSaving(false);
    }
  }

  const unitWord = units === 'metric' ? 'kilograms' : 'pounds';
  const firstLoad = loading && days.length === 0;

  return (
    <Screen scroll>
      {/* Log or edit */}
      <View style={styles.section}>
        <AppText variant="title" accessibilityRole="header">
          {editing ? 'Edit weigh-in' : 'Log weight'}
        </AppText>
        <AppText variant="small" tone="muted">
          {editing ? whenLabel(editing) : `Today · ${formatDate(today)}`}
        </AppText>

        {!editing && todayDay ? (
          <AppText variant="small" tone="highlight">
            {todayDay.count === 1
              ? `Logged today: ${label(todayDay.averageKg)}.`
              : `Today’s average: ${label(todayDay.averageKg)} (avg of ${todayDay.count}).`}{' '}
            Saving adds another weigh-in.
          </AppText>
        ) : null}

        <WeightForm
          // Reset the input when what it edits, its saved value, or the units change, and
          // after each added Weigh-in.
          key={editing ? `${editing.id}-${editing.updatedAt}-${units}` : `new-${added}-${units}`}
          units={units}
          initialWeightKg={editing?.weightKg ?? null}
          submitLabel={editing ? 'Save changes' : 'Add weigh-in'}
          inputLabel={
            editing ? `Weight for ${whenLabel(editing)} in ${unitWord}` : `Today’s weight in ${unitWord}`
          }
          saving={saving}
          onSubmit={(kg) => void save(kg)}
          onInvalid={(message) => setFeedback({ kind: 'error', message })}
          onCancel={
            editing
              ? () => {
                  setEditing(null);
                  setFeedback(null);
                }
              : undefined
          }
        />

        {feedback ? (
          <AppText
            variant="small"
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
            style={feedback.kind === 'error' ? styles.errorText : styles.successText}
          >
            {feedback.message}
          </AppText>
        ) : null}
      </View>

      <Rule />

      {/* History */}
      <View style={styles.section}>
        <SectionHeader title="Recent" />
        {error ? (
          <View style={styles.readError} accessibilityRole="alert">
            <AppText variant="small" style={styles.errorText}>
              Couldn’t load your weigh-ins{days.length ? '; showing the last ones loaded' : ''}.
            </AppText>
            <AppButton title="Try again" variant="secondary" onPress={() => void refresh()} />
          </View>
        ) : null}

        {firstLoad ? (
          <ActivityIndicator color={colors.textMuted} accessibilityLabel="Loading weigh-ins" />
        ) : days.length === 0 && !error ? (
          <EmptyState message="No weigh-ins yet. Log your first one above." />
        ) : (
          <View>
            {days.map((day) => (
              <WeighInDay
                key={day.day}
                day={day}
                units={units}
                isToday={day.day === today}
                expanded={expanded.has(day.day)}
                onToggle={() => toggle(day.day)}
                editingId={editing?.id ?? null}
                disabled={saving}
                onEdit={(weighIn) => {
                  setEditing(weighIn);
                  setFeedback(null);
                }}
                onDelete={(weighIn) => void remove(weighIn)}
              />
            ))}
          </View>
        )}
      </View>
    </Screen>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    section: { gap: spacing.sm },
    readError: {
      gap: spacing.sm,
      paddingVertical: spacing.xs,
      paddingLeft: spacing.sm,
      borderLeftWidth: 2,
      borderLeftColor: c.danger,
    },
    errorText: { color: c.danger },
    successText: { color: c.textMuted },
  });
