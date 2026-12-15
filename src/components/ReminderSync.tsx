import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { useNow } from '@/hooks/useNow';
import { useReminders } from '@/hooks/useReminders';
import { useWeighIns } from '@/hooks/useWeighIns';
import { todayKey } from '@/lib/weight';
import { hasWeighInOnDay } from '@/lib/weighIns';
import { onReminderOpened, syncReminders } from '@/notifications/reminders';

/**
 * Keeps scheduled weigh-in reminders in step with the app (renders nothing). It rebuilds
 * the schedule when reminders are switched on or off, when today's first Weigh-in is
 * logged or its last one removed, when the day changes, and when the app returns to the foreground. It also makes
 * the one-time reminder offer after the first weigh-in, and opens Weight when a reminder
 * is tapped.
 */
export function ReminderSync() {
  const { days, loaded: weighInsLoaded } = useWeighIns();
  const reminders = useReminders();
  const today = todayKey(useNow());
  const loggedToday = hasWeighInOnDay(days, today);
  // Bumped when the app comes back to the foreground, to resync and re-check permission.
  const [foregrounds, setForegrounds] = useState(0);
  const { loaded, enabled, permission, refreshPermission, offerAfterFirstWeighIn } = reminders;

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (status) => {
      if (status === 'active') setForegrounds((n) => n + 1);
    });
    return () => subscription.remove();
  }, []);

  useEffect(() => onReminderOpened(() => router.push('/weight')), []);

  useEffect(() => {
    if (foregrounds > 0) void refreshPermission();
  }, [foregrounds, refreshPermission]);

  // After the first weigh-in, ask once (never again, whatever the answer).
  useEffect(() => {
    if (loaded && weighInsLoaded && days.length > 0) void offerAfterFirstWeighIn();
  }, [loaded, weighInsLoaded, days.length, offerAfterFirstWeighIn]);

  useEffect(() => {
    if (!loaded || !weighInsLoaded) return;
    syncReminders({ enabled, loggedToday }).catch((error: unknown) => {
      console.warn('Could not update weigh-in reminders', error);
    });
  }, [loaded, weighInsLoaded, enabled, permission, loggedToday, today, foregrounds]);

  return null;
}
