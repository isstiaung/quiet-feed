/** The words the settings screen shows for reporting. */
import type { PairOutcome, ReportState } from './reporter';

export function pairMessage(outcome: PairOutcome): string {
  switch (outcome) {
    case 'ok':
      return '';
    case 'bad_server':
      return 'That address won\'t work. Use your server\'s https address, like rotreport.example.com.';
    case 'bad_code_format':
      return 'A pairing code is 10 letters and digits, like ABCDE-12345.';
    case 'bad_code':
      return 'The server didn\'t accept that code. Codes last 10 minutes and work once; get a new one from your dashboard.';
    case 'too_many':
      return 'Too many tries. Wait 10 minutes, then use a new code.';
    case 'unreachable':
      return 'Couldn\'t reach that server. Check the address and your connection.';
    default:
      return 'The server\'s reply wasn\'t what a Rot Report server sends. Check the address.';
  }
}

function ago(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return minutes === 1 ? '1 minute ago' : `${minutes} minutes ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return hours === 1 ? '1 hour ago' : `${hours} hours ago`;
  return `${Math.floor(hours / 24)} days ago`;
}

/** One line saying how sending is going. */
export function syncLine(state: ReportState, now: number): string {
  if (state.status === 'off') return 'Off. Nothing is collected or sent.';
  if (state.status === 'unpaired') return 'Not paired yet. Nothing is collected or sent.';
  if (state.status === 'repair') return 'Your server no longer accepts this phone. Pair it again to keep sending.';
  const waiting = state.waiting === 0 ? '' : state.waiting === 1 ? ' 1 record waiting.' : ` ${state.waiting} records waiting.`;
  const sent = state.lastSyncAt === null ? 'Nothing sent yet.' : `Last sent ${ago(Math.max(0, now - state.lastSyncAt))}.`;
  return (state.offline ? 'Can\'t reach your server; will try again. ' : '') + sent + waiting;
}
