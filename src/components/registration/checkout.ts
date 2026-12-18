import type { TournamentBankAccount, MockEvent } from '@/data/mockTournaments';
import { createClient } from '@/lib/supabase/client';
import { holdRegistrationSlot } from '@/lib/services/registrationService';
import { isLocal, type Details } from '@/components/tournaments/public/details';

export type Player = { name: string; phone: string; club: string; partner: string };
export type Order = {
  id: string;
  state: 'submitted' | 'paid' | 'pending' | 'approved' | 'rejected';
  reason?: string;
  eventId?: string;
  ref: string;
  fee: number;
  team: string;
  expires?: string;
  bank?: TournamentBankAccount;
};
export function validBank(bank?: TournamentBankAccount) {
  return Boolean(
    bank &&
    /^[a-zA-Z0-9]{2,15}$/.test(bank.bankId) &&
    /^\d{5,24}$/.test(bank.accountNumber) &&
    bank.accountNumber !== '0988889999' &&
    bank.accountHolder?.trim()
  );
}
export function validReceipt(file: File) {
  return (
    ['image/jpeg', 'image/png', 'image/webp'].includes(file.type) &&
    file.size > 0 &&
    file.size <= 5242880
  );
}
export const doubles = (event?: Pick<MockEvent, 'eventType'> | null) =>
  Boolean(event && ['md', 'wd', 'xd'].includes(event.eventType));
export const tieredPairing = (
  event?: Pick<MockEvent, 'eventType' | 'pairingMode' | 'stageConfigs'> | null
) =>
  Boolean(
    event &&
    doubles(event) &&
    (event.pairingMode === 'draw_tiered' || event.stageConfigs?.pairing_mode === 'draw_tiered')
  );
export const requiresPartner = (
  event?: Pick<MockEvent, 'eventType' | 'pairingMode' | 'stageConfigs'> | null
) => Boolean(event && doubles(event) && !tieredPairing(event));
export const cleanPhone = (phone: string) => phone.replace(/[ .()-]/g, '');
export function validPlayer(p: Player, event: MockEvent) {
  return Boolean(
    p.name.trim() &&
    /^(0|\+84)\d{9}$/.test(cleanPhone(p.phone)) &&
    (!requiresPartner(event) || p.partner.trim())
  );
}
export async function checkout(t: Details, event: MockEvent, p: Player): Promise<Order> {
  const partner = requiresPartner(event) ? p.partner.trim() : null;
  const team = [p.name.trim(), partner].filter(Boolean).join(' / ');
  const fee = event.entryFee;
  if (t.sample) {
    return {
      id: 'sample',
      team,
      fee,
      state: fee ? 'pending' : 'submitted',
      ref: 'DEMO VT 2027',
      expires: new Date(Date.now() + 900000).toISOString(),
    };
  }
  if (isLocal(t)) {
    if (fee !== 0) throw Error('OFFLINE');
    const result = await holdRegistrationSlot({
      tournamentId: t.id,
      tournamentSlug: t.slug,
      eventId: event.id,
      eventName: event.nameVi,
      athleteId: 'local',
      athleteName: p.name.trim(),
      athletePhone: cleanPhone(p.phone),
      club: p.club,
      teamName: team,
      partnerName: partner,
      paymentAmount: 0,
    });
    if (!result.success || !result.registrationId) throw Error('OFFLINE');
    return {
      id: result.registrationId,
      team,
      fee,
      state: 'submitted',
      ref: result.reconciliationCode || result.registrationId,
    };
  }
  const { data, error } = await createClient().rpc('athlete_checkout', {
    p_event: event.id,
    p_name: p.name.trim(),
    p_phone: cleanPhone(p.phone),
    p_partner: partner,
    p_club: p.club.trim(),
    p_fee: fee,
  });
  const order = data as (Order & { code?: string }) | null;
  if (
    error ||
    !order?.id ||
    Number(order.fee) !== fee ||
    !order.ref ||
    !['pending', 'submitted', 'paid', 'approved', 'rejected'].includes(order.state)
  )
    throw Error(error?.message || order?.code || 'INVALID_ORDER');
  return order;
}
const RECEIPT_EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};
export async function upload(order: Order, userId: string, file: File) {
  const ext = RECEIPT_EXTENSIONS[file.type];
  if (!validReceipt(file) || !ext || !order.id) throw Error('INVALID_FILE');
  const db = createClient();
  const { data: authData } = await db.auth.getUser();
  if (!authData?.user?.id || authData.user.id !== userId) {
    throw Error('AUTH_MISMATCH');
  }
  const uid = authData?.user?.id || userId;
  if (!uid) throw Error('INVALID_FILE');
  const path = [uid, order.id, `${crypto.randomUUID()}.${ext}`].join('/');
  const { error } = await db.storage.from('vt-receipts').upload(path, file, {
    upsert: false,
    contentType: file.type,
  });
  if (error) throw error;
  const result = await db.rpc('submit_vt_receipt', {
    p_registration: order.id,
    p_path: path,
  });
  if (result.error || result.data !== true) throw Error(result.error?.message || 'UPLOAD_FAILED');
}
