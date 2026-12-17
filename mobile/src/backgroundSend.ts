/**
 * Sends waiting records after the app has been put away. Leaving the app
 * starts a send, but Android may suspend the app before it finishes; this
 * job, run by Android's own scheduler when there is a connection, picks up
 * whatever was left.
 *
 * Imported by index.ts so the task is defined before Android can run it.
 */
import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import { reporter } from './report';
import { BACKGROUND_EVERY_MINUTES, BACKGROUND_TASK, wantsBackgroundSend } from './utils/report/background';

TaskManager.defineTask(BACKGROUND_TASK, async () => {
  try {
    await reporter.ensureLoaded();
    await reporter.sync();
    await reporter.saveRecords();
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

let registered: boolean | null = null;

/** Adds or removes the job to match whether reporting is on and paired. */
export async function matchBackgroundSend(): Promise<void> {
  const wanted = wantsBackgroundSend(reporter.getState());
  if (registered === wanted) return;
  try {
    const exists = await TaskManager.isTaskRegisteredAsync(BACKGROUND_TASK);
    if (wanted && !exists) {
      await BackgroundTask.registerTaskAsync(BACKGROUND_TASK, { minimumInterval: BACKGROUND_EVERY_MINUTES });
    } else if (!wanted && exists) {
      await BackgroundTask.unregisterTaskAsync(BACKGROUND_TASK);
    }
    registered = wanted;
  } catch {
    // Background work can be unavailable or restricted. Sending while the
    // app is open still works.
    registered = null;
  }
}
