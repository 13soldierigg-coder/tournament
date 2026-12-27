export interface CourtPinSession {
  tournamentId: string;
  tournamentSlug: string;
  tournamentName: string;
  courtNumber: number;
  courtsCount?: number;
  pin: string;
  refereeName: string;
  expiresAt: number;
}

export interface PreviewCourtPinRecord {
  courtNumber: number;
  pin: string;
  refereeName: string | null;
  updatedAt: string;
}

export interface CourtPinSlotInfo {
  courtNumber: number;
  hasPin: boolean;
  refereeName: string | null;
  updatedAt: string | null;
  assignedEmail: string | null;
}

const PIN_SESSION_KEY = 'vt-court-pin-sessions:v1';
const PIN_SESSION_TTL_MS = 16 * 60 * 60 * 1000;
const PREVIEW_PIN_PREFIX = 'vt-preview-court-pins:v1:';

function sessionKey(slug: string, courtNumber: number): string {
  return `${slug.trim().toLowerCase()}::${courtNumber}`;
}

function readAllSessions(): Record<string, CourtPinSession> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(PIN_SESSION_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, CourtPinSession>;
    if (!parsed || typeof parsed !== 'object') return {};
    const now = Date.now();
    const valid: Record<string, CourtPinSession> = {};
    let mutated = false;
    for (const [k, item] of Object.entries(parsed)) {
      if (item && typeof item.expiresAt === 'number' && item.expiresAt > now && item.pin) {
        valid[k] = item;
      } else {
        mutated = true;
      }
    }
    if (mutated) {
      localStorage.setItem(PIN_SESSION_KEY, JSON.stringify(valid));
    }
    return valid;
  } catch {
    return {};
  }
}

export function saveCourtPinSession(
  entry: Omit<CourtPinSession, 'expiresAt'>,
  nowMs = Date.now()
): CourtPinSession {
  const full: CourtPinSession = {
    ...entry,
    expiresAt: nowMs + PIN_SESSION_TTL_MS,
  };
  if (typeof window !== 'undefined') {
    const map = readAllSessions();
    map[sessionKey(entry.tournamentSlug, entry.courtNumber)] = full;
    try {
      localStorage.setItem(PIN_SESSION_KEY, JSON.stringify(map));
    } catch {
      // Ignore storage quota errors cleanly
    }
  }
  return full;
}

export function getCourtPinSession(slug: string, courtNumber: number): CourtPinSession | null {
  if (!slug || courtNumber < 1) return null;
  const map = readAllSessions();
  return map[sessionKey(slug, courtNumber)] ?? null;
}

export function clearCourtPinSession(slug: string, courtNumber: number): void {
  if (typeof window === 'undefined') return;
  const map = readAllSessions();
  const key = sessionKey(slug, courtNumber);
  if (key in map) {
    delete map[key];
    try {
      localStorage.setItem(PIN_SESSION_KEY, JSON.stringify(map));
    } catch {
      // Ignore storage errors
    }
  }
}

export function clearAllCourtPinSessions(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(PIN_SESSION_KEY);
  } catch {
    // Ignore storage errors
  }
}

function readPreviewPinMap(slug: string): Record<number, PreviewCourtPinRecord> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(`${PREVIEW_PIN_PREFIX}${slug}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<number, PreviewCourtPinRecord>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function listPreviewCourtPins(slug: string, courtsCount: number): CourtPinSlotInfo[] {
  const map = readPreviewPinMap(slug);
  const count = Math.max(1, courtsCount || 4);
  return Array.from({ length: count }, (_, idx) => {
    const courtNumber = idx + 1;
    const rec = map[courtNumber];
    return {
      courtNumber,
      hasPin: Boolean(rec?.pin),
      refereeName: rec?.refereeName ?? null,
      updatedAt: rec?.updatedAt ?? null,
      assignedEmail: null,
    };
  });
}

export function setPreviewCourtPin(
  slug: string,
  courtNumber: number,
  pin: string,
  refereeName?: string | null
): void {
  if (typeof window === 'undefined') return;
  const trimmedPin = pin.trim();
  const trimmedName = refereeName?.trim() || null;
  const map = readPreviewPinMap(slug);

  if (!trimmedPin) {
    delete map[courtNumber];
  } else {
    if (!/^[0-9]{4,6}$/.test(trimmedPin)) {
      throw new Error('INVALID_PIN_FORMAT');
    }
    map[courtNumber] = {
      courtNumber,
      pin: trimmedPin,
      refereeName: trimmedName,
      updatedAt: new Date().toISOString(),
    };
  }

  localStorage.setItem(`${PREVIEW_PIN_PREFIX}${slug}`, JSON.stringify(map));
}

export function verifyPreviewCourtPin(
  slug: string,
  courtNumber: number,
  pin: string
): { valid: boolean; code?: string; refereeName?: string; message?: string } {
  const map = readPreviewPinMap(slug);
  const rec = map[courtNumber];
  const trimmedPin = pin.trim();
  if (!rec) {
    // Allow default sample PIN 1234 in preview if organizer hasn't set one yet
    if (trimmedPin === '1234' || trimmedPin === '8888') {
      return { valid: true, refereeName: `Trọng Tài Sân ${courtNumber}` };
    }
    return {
      valid: false,
      code: 'PIN_NOT_FOUND',
      message: `Sân ${courtNumber} chưa đặt mã PIN (chế độ thử nhận mã mặc định 1234 hoặc mã do BTC tạo).`,
    };
  }
  if (rec.pin !== trimmedPin) {
    return {
      valid: false,
      code: 'INVALID_PIN',
      message: 'Mã PIN sân không chính xác.',
    };
  }
  return {
    valid: true,
    refereeName: rec.refereeName || `Trọng Tài Sân ${courtNumber}`,
  };
}
