import { createClient } from '@/lib/supabase/client';
import type { EventType, PaymentStatus, RegistrationStatus } from '@/types/database';
import type { RegistrationRow, ReviewDecisionResult } from './reconciliation';
import type { TierCode } from './tieredPairing';

export type ManualSettlement = 'paid' | 'waived' | 'pending';

export type ManualEntryInput = {
  athleteName: string;
  partnerName?: string;
  club?: string;
  phone?: string;
  pairingTier?: TierCode | null;
};

export type BulkRowError = 'MISSING_NAME' | 'MISSING_PARTNER' | 'SAME_PARTNER' | null;

export type ParsedBulkRow = {
  lineNumber: number;
  raw: string;
  athleteName: string;
  partnerName: string;
  club: string;
  phone: string;
  pairingTier: TierCode | null;
  error: BulkRowError;
};

export type AddManualEntriesResult = {
  success: boolean;
  inserted_count: number;
  status: RegistrationStatus;
  payment_status: PaymentStatus;
  registration_ids: string[];
};

const DOUBLES_EVENT_TYPES: ReadonlySet<string> = new Set<EventType>(['md', 'wd', 'xd']);

export function isDoublesEvent(eventType?: string | null): boolean {
  return Boolean(eventType && DOUBLES_EVENT_TYPES.has(eventType));
}

export function isManualRegistration(row: Pick<RegistrationRow, 'payment_ref'>): boolean {
  const ref = row.payment_ref || '';
  return ref.startsWith('MAN') || ref.startsWith('MANUAL');
}

export function isManualPendingUnpaid(
  row: Pick<RegistrationRow, 'status' | 'payment_ref'>
): boolean {
  return isManualRegistration(row) && (row.status === 'pending' || row.status === 'waitlisted');
}

function normalizePhone(raw: string): string {
  return raw.replace(/[\s.-]+/g, '');
}

function extractPhoneFromSegment(segment: string): { cleaned: string; phone: string } {
  const match = segment.match(/(?:^|\b)((?:0|\+84)(?:[\s.-]?\d){9})(?:\b|$)/);
  if (!match) {
    return { cleaned: segment.trim(), phone: '' };
  }
  const phone = normalizePhone(match[1]);
  const cleaned = segment.replace(match[0], ' ').replace(/\s+/g, ' ').trim();
  return { cleaned, phone };
}

function splitParts(line: string): string[] {
  if (line.includes('\t')) {
    return line
      .split(/\t+/)
      .map((part) => part.trim())
      .filter(Boolean);
  }
  if (line.includes('|')) {
    return line
      .split(/\s*\|\s*/)
      .map((part) => part.trim())
      .filter(Boolean);
  }
  if (line.includes(';')) {
    return line
      .split(/\s*;\s*/)
      .map((part) => part.trim())
      .filter(Boolean);
  }
  if (/\s+[-–—]\s+/.test(line)) {
    return line
      .split(/\s+[-–—]\s+/)
      .map((part) => part.trim())
      .filter(Boolean);
  }
  if (line.includes(',')) {
    return line
      .split(/\s*,\s*/)
      .map((part) => part.trim())
      .filter(Boolean);
  }
  return line ? [line] : [];
}

function splitDoublesNames(text: string): [string, string] | null {
  const parts = text
    .split(/\s*(?:\/|\+|&)\s*/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length < 2) return null;
  return [parts[0], parts.slice(1).join(' / ')];
}

function isLikelyClubLabel(text: string): boolean {
  return /^(?:clb|câu lạc bộ|club|đơn vị|team)\b/i.test(text.trim());
}

export function parseStandaloneTierToken(raw: string): TierCode | null {
  const normalized = raw
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/^(?:trình|hạng|nhóm|giỏ|bậc|tier|pot)\s*[:.]?\s*/i, '')
    .trim();

  if (!normalized) return null;
  const upper = normalized.toUpperCase();

  if (upper === 'A' || upper === 'B' || upper === 'C' || upper === 'D') {
    return upper;
  }
  if (/^(MA|MB|MC|MD|FA|FB|FC|FD)$/.test(upper)) {
    return upper as TierCode;
  }
  if (upper === 'NAM' || upper === 'M' || upper === 'MALE' || upper === 'MEN') {
    return 'M';
  }
  if (
    upper === 'NỮ' ||
    upper === 'NU' ||
    upper === 'F' ||
    upper === 'FEMALE' ||
    upper === 'WOMEN'
  ) {
    return 'F';
  }

  const mixedMatch = normalized.match(/^(nam|nữ|nu|male|men|female|women)\s*([abcd])$/i);
  if (mixedMatch) {
    const g = mixedMatch[1].toLowerCase();
    const level = mixedMatch[2].toUpperCase();
    const prefix = g === 'nam' || g === 'male' || g === 'men' ? 'M' : 'F';
    return `${prefix}${level}` as TierCode;
  }

  return null;
}

function extractInlineKeywordTier(text: string): { cleaned: string; tier: TierCode | null } {
  const match = text.match(
    /(?:^|\s)(?:trình|hạng|nhóm|giỏ|bậc)\s*[:.]?\s*(?:(nam|nữ|nu)\s+)?([abcd])\s*$/i
  );
  if (!match) {
    return { cleaned: text.trim(), tier: null };
  }
  const gender = match[1]?.toLowerCase();
  const level = match[2].toUpperCase();
  const tier = (gender ? `${gender === 'nam' ? 'M' : 'F'}${level}` : level) as TierCode;
  const cleaned = text.slice(0, match.index).trim();
  return { cleaned, tier };
}

export function parseBulkManualEntries(
  rawText: string,
  isDoubles: boolean,
  defaultClub = '',
  options?: { allowTier?: boolean; isMixed?: boolean }
): ParsedBulkRow[] {
  const fallbackClub = defaultClub.trim();
  const allowTier = !isDoubles && Boolean(options?.allowTier);
  const lines = rawText.split(/\r?\n/);
  const rows: ParsedBulkRow[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i].trim();
    if (!raw) continue;

    let working = raw.replace(/^\s*(?:#?\d+(?:[.)]\s+|:\s+|\s+[-–—]\s+)|[-•*]\s+)/, '').trim();

    let parenClub = '';
    let detectedPhone = '';
    let pairingTier: TierCode | null = null;

    const parenMatch = working.match(/\s*\(([^()]+)\)\s*$/);
    if (parenMatch) {
      const inner = extractPhoneFromSegment(parenMatch[1]);
      if (inner.phone && !detectedPhone) detectedPhone = inner.phone;
      const parenTier = allowTier ? parseStandaloneTierToken(inner.cleaned) : null;
      if (parenTier) {
        pairingTier = parenTier;
      } else {
        parenClub = inner.cleaned;
      }
      working = working.slice(0, parenMatch.index).trim();
    }

    const rawParts = splitParts(working);
    const segments: string[] = [];

    for (const part of rawParts) {
      const extracted = extractPhoneFromSegment(part);
      if (extracted.phone && !detectedPhone) {
        detectedPhone = extracted.phone;
      }
      if (extracted.cleaned) {
        segments.push(extracted.cleaned);
      }
    }

    let athleteName = '';
    let partnerName = '';
    let club = '';

    if (isDoubles) {
      const first = segments[0] || '';
      const paired = splitDoublesNames(first);
      if (paired) {
        athleteName = paired[0];
        partnerName = paired[1];
        club = segments.slice(1).join(' · ') || parenClub || fallbackClub;
      } else {
        athleteName = first;
        const second = segments[1] || '';
        if (second && !isLikelyClubLabel(second)) {
          partnerName = second;
          club = segments.slice(2).join(' · ') || parenClub || fallbackClub;
        } else {
          partnerName = '';
          club = segments.slice(1).join(' · ') || parenClub || fallbackClub;
        }
      }
    } else {
      let firstSeg = segments[0] || '';
      if (allowTier && !pairingTier) {
        const inlineTier = extractInlineKeywordTier(firstSeg);
        if (inlineTier.tier) {
          pairingTier = inlineTier.tier;
          firstSeg = inlineTier.cleaned;
        }
      }
      athleteName = firstSeg;

      const remainingClubs: string[] = [];
      for (const seg of segments.slice(1)) {
        if (allowTier && !pairingTier) {
          const parsedTier = parseStandaloneTierToken(seg);
          if (parsedTier) {
            pairingTier = parsedTier;
            continue;
          }
        }
        remainingClubs.push(seg);
      }
      club = remainingClubs.join(' · ') || parenClub || fallbackClub;
    }

    athleteName = athleteName.replace(/\s+/g, ' ').trim();
    partnerName = partnerName.replace(/\s+/g, ' ').trim();
    club = club.replace(/\s+/g, ' ').trim();

    let error: BulkRowError = null;
    if (!athleteName) {
      error = 'MISSING_NAME';
    } else if (isDoubles && !partnerName) {
      error = 'MISSING_PARTNER';
    } else if (isDoubles && partnerName.toLowerCase() === athleteName.toLowerCase()) {
      error = 'SAME_PARTNER';
    }

    rows.push({
      lineNumber: i + 1,
      raw,
      athleteName,
      partnerName,
      club,
      phone: detectedPhone,
      pairingTier,
      error,
    });
  }

  return rows;
}

export async function submitManualEntries(params: {
  eventId: string;
  entries: ManualEntryInput[];
  settlement: ManualSettlement;
  note?: string | null;
}): Promise<AddManualEntriesResult> {
  const payload = params.entries.map((item) => ({
    athlete_name: item.athleteName.trim(),
    partner_name: item.partnerName?.trim() || null,
    club: item.club?.trim() || null,
    phone: item.phone?.trim() || null,
    pairing_tier: item.pairingTier ?? null,
  }));

  const { data, error } = await createClient().rpc('add_manual_vt_entries', {
    p_event: params.eventId,
    p_entries: payload,
    p_settlement: params.settlement,
    p_note: params.note?.trim() || null,
  });

  if (error) {
    throw error;
  }
  if (!data || data.success !== true) {
    throw new Error('MANUAL_ADD_FAILED');
  }
  return data;
}

export async function confirmManualRegistration(params: {
  registrationId: string;
  approve: boolean;
  waive?: boolean;
  note?: string | null;
}): Promise<ReviewDecisionResult> {
  const { data, error } = await createClient().rpc('confirm_manual_vt_registration', {
    p_registration: params.registrationId,
    p_approve: params.approve,
    p_waive: Boolean(params.waive),
    p_note: params.note?.trim() || null,
  });

  if (error) {
    throw error;
  }
  if (!data || data.success !== true) {
    throw new Error('REVIEW_FAILED');
  }
  return data;
}

export type UpdateRegistrationResult = {
  success: boolean;
  registration_id: string;
  entry_id: string | null;
  team_name: string;
};

export type DeleteRegistrationResult = {
  success: boolean;
  deleted_id: string;
  unpaired_entry_id: string | null;
};

export async function updateRegistrationEntry(params: {
  registrationId: string;
  athleteName: string;
  partnerName?: string | null;
  club?: string | null;
  phone?: string | null;
  eventId?: string | null;
  pairingTier?: TierCode | null;
  adminNotes?: string | null;
}): Promise<UpdateRegistrationResult> {
  const { data, error } = await createClient().rpc('update_vt_registration', {
    p_registration: params.registrationId,
    p_athlete_name: params.athleteName.trim(),
    p_partner_name: params.partnerName?.trim() || null,
    p_club: params.club?.trim() || null,
    p_phone: params.phone?.trim() || null,
    p_event_id: params.eventId || null,
    p_pairing_tier: params.pairingTier ?? null,
    p_admin_notes: params.adminNotes?.trim() || null,
  });

  if (error) {
    throw error;
  }
  if (!data || data.success !== true) {
    throw new Error('UPDATE_REGISTRATION_FAILED');
  }
  return data;
}

export async function deleteRegistrationEntry(
  registrationId: string
): Promise<DeleteRegistrationResult> {
  const { data, error } = await createClient().rpc('delete_vt_registration', {
    p_registration: registrationId,
  });

  if (error) {
    throw error;
  }
  if (!data || data.success !== true) {
    throw new Error('DELETE_REGISTRATION_FAILED');
  }
  return data;
}
