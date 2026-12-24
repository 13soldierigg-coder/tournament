const VN_TZ = 'Asia/Ho_Chi_Minh';

/** Normalizes SQL/Postgres timestamps like `2026-12-26 23:59:59.999+00` into ISO-8601. */
export function normalizeTimestamp(raw: string): string {
  const trimmed = raw.trim();
  const withT = /^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})/.test(trimmed)
    ? trimmed.replace(' ', 'T')
    : trimmed;
  return withT.replace(/([+-]\d{2})$/, '$1:00');
}

/** Shifts a `YYYY-MM-DD` date string by `deltaDays` days in UTC calendar math. */
export function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const match = isoDate.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return isoDate;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = Date.UTC(year, month - 1, day + deltaDays);
  const shifted = new Date(utc);
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}-${String(shifted.getUTCDate()).padStart(2, '0')}`;
}

/** Formats `YYYY-MM-DD` deterministically as `DD/MM/YYYY`. */
export function isoToDdMmYyyy(isoDate: string): string {
  const match = isoDate.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return isoDate;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

/** Parses `DD/MM/YYYY` or `YYYY-MM-DD` and validates calendar existence. */
export function ddMmYyyyToIso(input: string): string | null {
  const trimmed = input.trim();
  const isoMatch = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  const dmyMatch = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  const parts = isoMatch
    ? { year: Number(isoMatch[1]), month: Number(isoMatch[2]), day: Number(isoMatch[3]) }
    : dmyMatch
      ? { year: Number(dmyMatch[3]), month: Number(dmyMatch[2]), day: Number(dmyMatch[1]) }
      : null;

  if (!parts) return null;
  if (parts.month < 1 || parts.month > 12 || parts.day < 1 || parts.day > 31) return null;

  const probe = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  if (
    probe.getUTCFullYear() !== parts.year ||
    probe.getUTCMonth() + 1 !== parts.month ||
    probe.getUTCDate() !== parts.day
  ) {
    return null;
  }

  return `${String(parts.year).padStart(4, '0')}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
}

export function isValidTime24(value: string): boolean {
  return /^([01]\d|2[0-3]):([0-5]\d)$/.test(value.trim());
}

/** Deterministic `DD/MM/YYYY` or `DD/MM/YYYY HH:mm` (24h) formatter in `Asia/Ho_Chi_Minh`. */
export function formatVnDateTime(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '—';
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return isoToDdMmYyyy(trimmed);
  }
  const ms = Date.parse(normalizeTimestamp(trimmed));
  if (!Number.isFinite(ms)) return '—';

  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: VN_TZ,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(ms));

  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== 'literal') map[part.type] = part.value;
  }
  return `${map.day}/${map.month}/${map.year} ${map.hour}:${map.minute}`;
}

/** Extracts Vietnam `YYYY-MM-DD` and `HH:mm` parts from an existing deadline string. */
export function extractVnDeadlineParts(
  rawDeadline: string | undefined,
  fallbackStartDate: string
): { date: string; time: string } {
  const trimmed = (rawDeadline || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return { date: trimmed, time: '23:59' };
  }
  const ms = Date.parse(normalizeTimestamp(trimmed));
  if (trimmed && Number.isFinite(ms)) {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: VN_TZ,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date(ms));
    const map: Record<string, string> = {};
    for (const part of parts) {
      if (part.type !== 'literal') map[part.type] = part.value;
    }
    if (map.year && map.month && map.day && map.hour && map.minute) {
      return { date: `${map.year}-${map.month}-${map.day}`, time: `${map.hour}:${map.minute}` };
    }
  }
  return { date: shiftIsoDate(fallbackStartDate, -1), time: '23:59' };
}

/** Builds an explicit Vietnam (+07:00) deadline timestamp string for API/DB storage. */
export function buildVnDeadlineIso(dateIso: string, time24 = '23:59'): string {
  const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(dateIso.trim()) ? dateIso.trim() : dateIso;
  const cleanTime = isValidTime24(time24) ? time24.trim() : '23:59';
  return `${cleanDate}T${cleanTime}:59.999+07:00`;
}
