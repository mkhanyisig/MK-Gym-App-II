import { Link } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppButton } from '@/components/AppButton';
import { AppText } from '@/components/AppText';
import { confirm } from '@/lib/confirm';
import { formatDate } from '@/lib/format';
import { formatWeight, type UnitSystem } from '@/lib/units';
import { canImportProfileWeight, entryUnitFor, todayKey } from '@/lib/weight';
import type { DailyWeight, EntryUnit, WeighIn } from '@/lib/weighIns';
import { spacing, type ThemeColors, useThemedStyles } from '@/theme';

type Props = {
  units: UnitSystem;
  /** The most recent recorded Day. */
  latest: DailyWeight | null;
  /** The saved Profile weight (not unsaved edits), used for the optional import. */
  profileWeightKg: number | null;
  weighInsLoaded: boolean;
  weighInsError: Error | null;
  dayCount: number;
  addWeighIn: (input: { weightKg: number; entryUnit: EntryUnit }) => Promise<WeighIn>;
};

type Feedback = { kind: 'success' | 'error'; message: string } | null;

/**
 * Where Profile's weight comes from, plus a link to log one. With Weigh-ins it shows
 * the latest Daily average and its Day (the weight field is hidden elsewhere). Without, the
 * Profile weight field is the fallback, and if it has a value the user can choose to
 * log it as today's weigh-in after confirming (never automatic, never backdated).
 */
export function ProfileWeight({
  units,
  latest,
  profileWeightKg,
  weighInsLoaded,
  weighInsError,
  dayCount,
  addWeighIn,
}: Props) {
  const styles = useThemedStyles(makeStyles);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const label = (kg: number) => {
    const weight = formatWeight(kg, units);
    return weight ? `${weight.value} ${weight.unit}` : '';
  };

  const canImport = canImportProfileWeight({ profileWeightKg, weighInsLoaded, dayCount });

  async function importProfileWeight() {
    if (profileWeightKg == null) return;
    const today = todayKey();
    const ok = await confirm({
      title: 'Log your Profile weight as today’s weigh-in?',
      message: `${label(profileWeightKg)} will be saved as your weigh-in for today (${formatDate(today)}). Your Profile weight stays as it is.`,
      confirmLabel: 'Log weigh-in',
    });
    if (!ok) return;
    setSaving(true);
    setFeedback(null);
    try {
      await addWeighIn({ weightKg: profileWeightKg, entryUnit: entryUnitFor(units) });
      setFeedback({ kind: 'success', message: `Saved ${label(profileWeightKg)} as today’s weigh-in.` });
    } catch {
      setFeedback({
        kind: 'error',
        message: 'Couldn’t save the weigh-in. Nothing was changed — please try again.',
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <View style={styles.container}>
      {latest ? (
        <View
          accessible
          accessibilityLabel={`Current weight, ${formatWeight(latest.averageKg, units)?.spoken}, ${
            latest.count >= 2 ? `average of ${latest.count} weigh-ins on` : 'logged'
          } ${formatDate(latest.day)}`}
        >
          <AppText variant="small" tone="muted">
            Current weight
          </AppText>
          <AppText style={styles.weight}>{label(latest.averageKg)}</AppText>
          <AppText variant="small" tone="muted">
            {latest.count >= 2 ? `Avg of ${latest.count}` : 'Latest weigh-in'} · {formatDate(latest.day)}
          </AppText>
        </View>
      ) : (
        <AppText variant="small" tone="muted">
          {weighInsError
            ? 'Couldn’t load your weigh-ins, so your Profile weight is used for now.'
            : 'No weigh-ins yet, so your Profile weight below is used. Log weigh-ins to track changes over time.'}
        </AppText>
      )}

      <Link
        href="/weight"
        style={styles.link}
        accessibilityRole="link"
        accessibilityLabel="Log weight. Opens your weigh-ins."
      >
        <AppText variant="label" tone="highlight">
          Log weight →
        </AppText>
      </Link>

      {canImport ? (
        <AppButton
          title={saving ? 'Saving…' : 'Log Profile weight as today’s weigh-in'}
          variant="secondary"
          onPress={() => void importProfileWeight()}
          disabled={saving}
        />
      ) : null}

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
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    container: { gap: spacing.sm },
    weight: { fontSize: 22, lineHeight: 28 },
    link: { alignSelf: 'flex-start', paddingVertical: 12, marginVertical: -8 },
    errorText: { color: c.danger },
    successText: { color: c.textMuted },
  });
