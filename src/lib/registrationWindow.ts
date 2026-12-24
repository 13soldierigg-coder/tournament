import type { MockTournament } from '@/data/mockTournaments';
import { normalizeTimestamp } from '@/lib/vnDateTime';

// A date without a time includes the entire day in Vietnam.
export function registrationOpen(
  t: Pick<MockTournament, 'status' | 'registrationDeadline'>,
  now = Date.now()
) {
  const value = t.registrationDeadline;
  if (t.status !== 'registration_open') return false;
  if (!value) return true;
  const until = Date.parse(
    value.length === 10 ? value + 'T23:59:59.999+07:00' : normalizeTimestamp(value)
  );
  return Number.isFinite(until) && now <= until;
}
