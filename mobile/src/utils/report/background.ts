/**
 * When the phone should keep a background job for sending. Only while
 * reporting is on and paired: with it off, or waiting to be paired again,
 * no job exists at all.
 */
import type { ReportState } from './reporter';

export const BACKGROUND_TASK = 'rot-report-send';
/** The least Android allows is 15 minutes; it picks the actual moment. */
export const BACKGROUND_EVERY_MINUTES = 30;

export function wantsBackgroundSend(state: ReportState): boolean {
  return state.status === 'ready';
}
