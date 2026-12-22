import { normalize } from '@/components/home/tournaments';
import { previewDetails } from '@/components/tournaments/public/details';
import { isSupabaseConfigured } from '@/lib/services/tournamentService';
import { createClient } from '@/lib/supabase/client';
import type {
  EventType,
  PaymentStatus,
  RegistrationStatus,
  TournamentStatus,
} from '@/types/database';

export type ProofItem = {
  id: string;
  storage_path: string;
  submitted_by: string;
  created_at: string;
  verified_at: string | null;
  rejected_at?: string | null;
  verified_by: string | null;
};

export type AthleteSummary = {
  id: string;
  full_name: string;
  display_name: string | null;
  phone: string | null;
  email: string | null;
  club: string | null;
};

export type EventSummary = {
  id: string;
  name: string;
  event_type: EventType;
  registration_fee: number;
  max_entries: number;
  stage_configs?: Record<string, unknown> | null;
};

export type RegistrationRow = {
  id: string;
  tournament_id: string;
  event_id: string;
  athlete_id: string;
  partner_id: string | null;
  partner_name: string | null;
  team_name: string;
  club: string | null;
  status: RegistrationStatus;
  payment_status: PaymentStatus;
  payment_amount: number;
  payment_ref: string | null;
  waitlist_expires_at: string | null;
  notes: string | null;
  admin_notes: string | null;
  pairing_tier?: string | null;
  paired_entry_id?: string | null;
  registered_at: string;
  reviewed_at: string | null;
  athlete: AthleteSummary | null;
  partner: AthleteSummary | null;
  event: EventSummary | null;
  proofs: ProofItem[];
};

export type TournamentSummary = {
  id: string;
  slug: string;
  name: string;
  organizer_id: string | null;
  status: TournamentStatus;
  start_date: string;
  end_date: string;
  venue: string | null;
  address: string | null;
  is_public: boolean;
};

export type ReviewFilter =
  'waived' | 'all' | 'pending_review' | 'paid' | 'awaiting_receipt' | 'rejected';

export type PaymentReviewState =
  'paid' | 'waived' | 'refunded' | 'pending_review' | 'rejected' | 'awaiting_receipt';

export type ReconciliationStats = {
  totalEntries: number;
  approvedEntries: number;
  pendingReceipts: number;
  pendingAmount: number;
  confirmedAmount: number;
};

export type LoadOrganizerRegistrationsResult =
  | { status: 'offline' }
  | { status: 'unauthenticated' }
  | { status: 'not_found' }
  | { status: 'forbidden'; tournamentName?: string }
  | {
      status: 'ready';
      tournament: TournamentSummary;
      events: EventSummary[];
      rows: RegistrationRow[];
      role: 'admin' | 'organizer';
    };

export type ReviewDecisionResult = {
  success: boolean;
  registration_id: string;
  status: RegistrationStatus;
  payment_status: PaymentStatus;
  entry_id: string | null;
  reviewed_at: string;
  admin_notes: string | null;
};

export function sortProofsNewestFirst(proofs: ProofItem[] | null | undefined): ProofItem[] {
  if (!Array.isArray(proofs) || proofs.length === 0) return [];
  return [...proofs].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
}

export function getLatestProof(row: Pick<RegistrationRow, 'proofs'>): ProofItem | null {
  return sortProofsNewestFirst(row.proofs)[0] ?? null;
}

export function hasPendingReceipt(
  row: Pick<RegistrationRow, 'status' | 'payment_status' | 'proofs'>
): boolean {
  return (
    (row.status === 'pending' || row.status === 'waitlisted') &&
    row.payment_status === 'unpaid' &&
    row.proofs.some((proof) => proof.verified_at === null && !proof.rejected_at)
  );
}

export function reviewable(row: RegistrationRow) {
  return (
    hasPendingReceipt(row) ||
    (['pending', 'waitlisted'].includes(row.status) &&
      row.payment_status === 'waived' &&
      row.payment_amount === 0)
  );
}
export function getPaymentReviewState(
  row: Pick<RegistrationRow, 'status' | 'payment_status' | 'proofs'>
): PaymentReviewState {
  if (row.payment_status === 'paid') return 'paid';
  if (row.status === 'rejected') return 'rejected';
  if (row.payment_status === 'waived') return 'waived';
  if (row.payment_status === 'refunded') return 'refunded';

  if (hasPendingReceipt(row)) return 'pending_review';
  return 'awaiting_receipt';
}

export function computeReconciliationStats(rows: RegistrationRow[]): ReconciliationStats {
  let approvedEntries = 0;
  let pendingReceipts = 0;
  let pendingAmount = 0;
  let confirmedAmount = 0;

  for (const row of rows) {
    const amount = Number(row.payment_amount || 0);
    if (row.status === 'approved') {
      approvedEntries += 1;
    }
    if (row.payment_status === 'paid') {
      confirmedAmount += amount;
    }
    if (hasPendingReceipt(row)) {
      pendingReceipts += 1;
      pendingAmount += amount;
    }
  }

  return {
    totalEntries: rows.length,
    approvedEntries,
    pendingReceipts,
    pendingAmount,
    confirmedAmount,
  };
}

export function extractContactPhone(row: Pick<RegistrationRow, 'athlete' | 'notes'>): string {
  const athletePhone = row.athlete?.phone?.trim();
  if (athletePhone) return athletePhone;
  const noteMatch = row.notes?.match(/((?:0|\+84)\d{9})/);
  return noteMatch ? noteMatch[1] : '';
}

export function filterRegistrations(
  rows: RegistrationRow[],
  options: { query: string; eventId: string; reviewFilter: ReviewFilter }
): RegistrationRow[] {
  const cleanQuery = normalize(options.query);
  return rows.filter((row) => {
    if (options.eventId !== 'all' && row.event_id !== options.eventId) {
      return false;
    }

    const reviewState = getPaymentReviewState(row);
    if (options.reviewFilter === 'pending_review' && reviewState !== 'pending_review') {
      return false;
    }
    if (options.reviewFilter === 'waived' && reviewState !== 'waived') return false;
    if (options.reviewFilter === 'paid' && reviewState !== 'paid') {
      return false;
    }
    if (options.reviewFilter === 'awaiting_receipt' && reviewState !== 'awaiting_receipt') {
      return false;
    }
    if (
      options.reviewFilter === 'rejected' &&
      row.status !== 'rejected' &&
      row.status !== 'withdrawn'
    ) {
      return false;
    }

    if (!cleanQuery) return true;

    const searchable = [
      row.team_name,
      row.athlete?.full_name,
      row.athlete?.display_name,
      row.partner?.full_name,
      row.partner_name,
      extractContactPhone(row),
      row.athlete?.email,
      row.club,
      row.payment_ref,
      row.event?.name,
    ]
      .filter(Boolean)
      .join(' ');

    return normalize(searchable).includes(cleanQuery);
  });
}

export function mapReconciliationError(error: unknown, en: boolean): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && 'message' in error
        ? String((error as { message: unknown }).message)
        : String(error || '');
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code: unknown }).code)
      : '';
  const combined = `${code} ${raw}`.toUpperCase();

  if (
    combined.includes('PGRST202') &&
    (combined.includes('UPDATE_VT_REGISTRATION') || combined.includes('DELETE_VT_REGISTRATION'))
  ) {
    return en
      ? 'Registration edit/delete RPC is missing on Supabase. Apply sql/manage_vt_registrations.sql and reload schema cache.'
      : 'Chưa cài đặt hàm sửa/xóa VĐV trên Supabase. Vui lòng chạy migration sql/manage_vt_registrations.sql trước khi thao tác.';
  }
  if (
    combined.includes('PGRST202') &&
    (combined.includes('ADD_MANUAL_VT_ENTRIES') ||
      combined.includes('CONFIRM_MANUAL_VT_REGISTRATION'))
  ) {
    return en
      ? 'Manual entry RPC is missing on Supabase. Apply sql/manual_entry_management.sql and refresh schema cache.'
      : 'Chưa cài đặt hàm thêm VĐV thủ công trên Supabase. Vui lòng chạy migration sql/manual_entry_management.sql trước khi thao tác.';
  }
  if (combined.includes('PGRST202') || combined.includes('REVIEW_VT_REGISTRATION')) {
    return en
      ? 'Reconciliation RPC is missing on Supabase. Apply sql/registration_reconciliation.sql and refresh schema cache.'
      : 'Chưa cài đặt hàm đối soát trên Supabase. Vui lòng chạy migration sql/registration_reconciliation.sql trước khi thao tác.';
  }
  if (combined.includes('DRAW_LOCKED')) {
    return en
      ? 'This event already has generated matches. Clear the draw before adding, changing events, or deleting entries.'
      : 'Nội dung này đã bốc thăm xếp lịch. Hãy hủy bốc thăm của nội dung trước khi thêm, chuyển nội dung hoặc xóa VĐV.';
  }
  if (combined.includes('PAIRED_ENTRY_LOCKED')) {
    return en
      ? 'This player is already committed to a tiered doubles pair. Unlock pairs before moving them to another event.'
      : 'VĐV này đã được chốt thành cặp chính thức. Hãy mở khóa cặp trong tab Chia trình & Ghép cặp trước khi chuyển nội dung.';
  }
  if (combined.includes('SAME_PARTNER')) {
    return en
      ? 'Partner name cannot be identical to the primary player name.'
      : 'Tên hai VĐV trong cặp đang trùng nhau.';
  }
  if (combined.includes('DUPLICATE_EVENT_ATHLETE')) {
    return en
      ? 'This athlete already has an active registration in the target event.'
      : 'Vận động viên này đã có hồ sơ đăng ký trong nội dung đích.';
  }
  if (combined.includes('QUOTA_EXCEEDED')) {
    return en
      ? 'Entry limit reached for this event. Increase max entries or reduce the batch size.'
      : 'Số lượng VĐV vượt quá giới hạn tối đa của nội dung thi đấu này.';
  }
  if (combined.includes('PARTNER_REQUIRED')) {
    return en
      ? 'Doubles events require both player names.'
      : 'Nội dung đánh đôi bắt buộc phải có đủ tên 2 VĐV.';
  }
  if (combined.includes('INVALID_PLAYER')) {
    return en
      ? 'Player name is invalid or empty. Check each entry and try again.'
      : 'Thông tin tên VĐV chưa hợp lệ. Vui lòng kiểm tra lại.';
  }
  if (combined.includes('TOURNAMENT_LOCKED')) {
    return en
      ? 'This tournament is already in progress or completed and cannot accept new entries.'
      : 'Giải đấu đã bắt đầu thi đấu hoặc kết thúc, không thể thêm hồ sơ mới.';
  }
  if (combined.includes('FORBIDDEN')) {
    return en
      ? 'You do not have permission to manage registrations for this tournament. Sign in as the tournament organizer or an admin.'
      : 'Bạn không có quyền đối soát hồ sơ của giải này. Vui lòng đăng nhập bằng tài khoản chủ giải hoặc quản trị viên.';
  }
  if (combined.includes('UNAUTHENTICATED') || combined.includes('JWT')) {
    return en
      ? 'Your session expired. Sign in again and retry.'
      : 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại rồi thử lại.';
  }
  if (combined.includes('NO_PENDING_RECEIPT')) {
    return en
      ? 'No pending receipt found for this registration. Refresh the list to verify current status.'
      : 'Hồ sơ chưa có biên lai đang chờ đối soát. Hãy làm mới danh sách để kiểm tra trạng thái mới nhất.';
  }
  if (combined.includes('ALREADY_APPROVED')) {
    return en
      ? 'This registration was already approved and confirmed as paid.'
      : 'Hồ sơ này đã được xác nhận thanh toán trước đó, không thể từ chối lại.';
  }
  if (combined.includes('INVALID_REGISTRATION_STATE')) {
    return en
      ? 'This registration can no longer be reconciled in its current state. Refresh the page.'
      : 'Trạng thái hồ sơ hiện tại không hợp lệ để đối soát. Vui lòng làm mới danh sách.';
  }
  if (combined.includes('OBJECT_NOT_FOUND') || combined.includes('SIGNED_URL')) {
    return en
      ? 'Could not create a temporary receipt link. Check private bucket vt-receipts policies and retry.'
      : 'Không tạo được đường dẫn tạm thời cho biên lai. Kiểm tra quyền truy cập bucket riêng tư vt-receipts rồi thử lại.';
  }
  if (combined.includes('NOT_FOUND')) {
    return en
      ? 'Registration record not found. Refresh the list to get the latest records.'
      : 'Không tìm thấy hồ sơ đăng ký. Hãy làm mới danh sách để đồng bộ lại.';
  }
  if (
    combined.includes('PGRST202') &&
    (combined.includes('CONFIGURE_EVENT_PAIRING') ||
      combined.includes('UPDATE_REGISTRATION_TIERS') ||
      combined.includes('COMMIT_TIERED_PAIRS') ||
      combined.includes('RESET_TIERED_PAIRS'))
  ) {
    return en
      ? 'Tiered pairing RPC is missing on Supabase. Apply sql/tiered_pairing_draw.sql and reload schema cache.'
      : 'Chưa cài đặt hàm chia trình ghép cặp trên Supabase. Vui lòng chạy sql/tiered_pairing_draw.sql trước khi thao tác.';
  }
  if (combined.includes('HAS_FIXED_ENTRIES')) {
    return en
      ? 'This event already has fixed-pair entries and cannot switch directly to tiered pairing.'
      : 'Nội dung này đã có đội cố định trong danh sách thi đấu, không thể chuyển sang chia trình ghép cặp.';
  }
  if (combined.includes('HAS_INDIVIDUAL_REGISTRATIONS')) {
    return en
      ? 'This event already has individual registrations and cannot switch back to fixed pairs.'
      : 'Nội dung đang có hồ sơ VĐV cá nhân, không thể chuyển lại thành đôi cố định.';
  }
  if (combined.includes('NOT_TIERED_EVENT')) {
    return en
      ? 'Enable tiered pairing draw mode for this event before committing pairs.'
      : 'Nội dung này chưa bật chế độ chia trình ghép cặp.';
  }
  if (combined.includes('DOUBLES_ONLY') || combined.includes('INVALID_PAIRING_CONFIG')) {
    return en
      ? 'Invalid pairing configuration. Tiered pairing applies only to doubles events.'
      : 'Cấu hình ghép cặp không hợp lệ hoặc chỉ áp dụng cho nội dung đánh đôi.';
  }
  if (combined.includes('INVALID_PAIRING_TIER')) {
    return en ? 'One or more player tier codes are invalid.' : 'Hạng trình được chọn không hợp lệ.';
  }
  if (combined.includes('DUPLICATE_PAIR_PLAYER')) {
    return en
      ? 'An athlete appears more than once in the pairing list.'
      : 'Có vận động viên bị trùng lặp giữa các cặp đấu.';
  }
  if (
    combined.includes('42703') &&
    (combined.includes('PAIRING_TIER') || combined.includes('PAIRED_ENTRY_ID'))
  ) {
    return en
      ? 'Database schema is missing tiered pairing columns. Apply sql/tiered_pairing_draw.sql and reload schema cache.'
      : 'Cơ sở dữ liệu thiếu cột chia trình (pairing_tier / paired_entry_id). Vui lòng chạy sql/tiered_pairing_draw.sql và tải lại schema.';
  }
  if (combined.includes('42703') || combined.includes('REJECTED_AT')) {
    return en
      ? 'Database schema is missing a recent column (e.g., payment_proofs.rejected_at). Apply sql/athlete_checkout.sql then sql/registration_reconciliation.sql and reload schema cache.'
      : 'Cơ sở dữ liệu thiếu cột mới (ví dụ payment_proofs.rejected_at). Vui lòng chạy sql/athlete_checkout.sql rồi sql/registration_reconciliation.sql và tải lại schema.';
  }
  return en
    ? 'Could not complete the request. Current registration data was left unchanged; retry or check your network.'
    : 'Chưa thể cập nhật dữ liệu. Trạng thái hồ sơ vẫn được giữ nguyên; vui lòng thử lại hoặc kiểm tra kết nối.';
}

export async function loadOrganizerRegistrations(
  slug: string
): Promise<LoadOrganizerRegistrationsResult> {
  if (!isSupabaseConfigured()) {
    return { status: 'offline' };
  }

  const db = createClient();
  const {
    data: { user },
    error: authError,
  } = await db.auth.getUser();

  if (authError || !user) {
    return { status: 'unauthenticated' };
  }

  const { data: tour, error: tourError } = await db
    .from('tournaments')
    .select('id, slug, name, organizer_id, status, start_date, end_date, venue, address, is_public')
    .eq('slug', slug)
    .maybeSingle();

  if (tourError) {
    throw tourError;
  }
  if (!tour) {
    return { status: 'not_found' };
  }

  const isPlatformAdmin = user.app_metadata?.role === 'admin';
  let ownsTournament = false;

  if (!isPlatformAdmin) {
    const { data: organizer, error: orgError } = await db
      .from('organizers')
      .select('id')
      .eq('user_id', user.id)
      .maybeSingle();

    if (orgError) {
      throw orgError;
    }

    ownsTournament = Boolean(
      organizer?.id && tour.organizer_id && organizer.id === tour.organizer_id
    );
  }

  if (!isPlatformAdmin && !ownsTournament) {
    return { status: 'forbidden', tournamentName: tour.name };
  }

  const [{ data: events, error: eventError }, { data: regs, error: regError }] = await Promise.all([
    db
      .from('tournament_events')
      .select('id, name, event_type, registration_fee, max_entries, stage_configs')
      .eq('tournament_id', tour.id)
      .order('created_at', { ascending: true }),
    db
      .from('tournament_registrations')
      .select(
        'id, tournament_id, event_id, athlete_id, partner_id, partner_name, team_name, club, status, payment_status, payment_amount, payment_ref, waitlist_expires_at, notes, admin_notes, pairing_tier, paired_entry_id, registered_at, reviewed_at, athlete:athletes!tournament_registrations_athlete_id_fkey(id, full_name, display_name, phone, email, club), partner:athletes!tournament_registrations_partner_id_fkey(id, full_name, display_name, phone, email, club), event:tournament_events!tournament_registrations_event_id_fkey(id, name, event_type, registration_fee, max_entries, stage_configs), proofs:payment_proofs!payment_proofs_registration_id_fkey(id, storage_path, submitted_by, created_at, verified_at, rejected_at, verified_by)'
      )
      .eq('tournament_id', tour.id)
      .order('registered_at', { ascending: false }),
  ]);

  if (eventError) throw eventError;
  if (regError) throw regError;

  const normalizedRows: RegistrationRow[] = (regs ?? []).map((row) => ({
    id: row.id,
    tournament_id: row.tournament_id,
    event_id: row.event_id,
    athlete_id: row.athlete_id,
    partner_id: row.partner_id,
    partner_name: row.partner_name,
    team_name: row.team_name,
    club: row.club,
    status: row.status,
    payment_status: row.payment_status,
    payment_amount: Number(row.payment_amount ?? 0),
    payment_ref: row.payment_ref,
    waitlist_expires_at: row.waitlist_expires_at,
    notes: row.notes,
    admin_notes: row.admin_notes,
    pairing_tier: row.pairing_tier ?? null,
    paired_entry_id: row.paired_entry_id ?? null,
    registered_at: row.registered_at,
    reviewed_at: row.reviewed_at,
    athlete: row.athlete ?? null,
    partner: row.partner ?? null,
    event: row.event
      ? {
          ...row.event,
          registration_fee: Number(row.event.registration_fee ?? 0),
        }
      : null,
    proofs: sortProofsNewestFirst(row.proofs),
  }));

  const normalizedEvents: EventSummary[] = (events ?? []).map((ev) => ({
    ...ev,
    registration_fee: Number(ev.registration_fee ?? 0),
  }));

  return {
    status: 'ready',
    tournament: tour,
    events: normalizedEvents,
    rows: normalizedRows,
    role: isPlatformAdmin ? 'admin' : 'organizer',
  };
}

export async function createShortSignedReceiptUrl(storagePath: string): Promise<string> {
  if (!storagePath) {
    throw new Error('SIGNED_URL_MISSING_PATH');
  }
  const { data, error } = await createClient()
    .storage.from('vt-receipts')
    .createSignedUrl(storagePath, 60);

  if (error || !data?.signedUrl) {
    throw error ?? new Error('SIGNED_URL_FAILED');
  }
  return data.signedUrl;
}

export async function submitRegistrationReview(params: {
  registrationId: string;
  approve: boolean;
  note?: string | null;
}): Promise<ReviewDecisionResult> {
  const { data, error } = await createClient().rpc('review_vt_registration', {
    p_registration: params.registrationId,
    p_paid: params.approve,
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

export function buildSampleReceiptDataUrl(row: RegistrationRow): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="420" viewBox="0 0 640 420">
    <rect width="640" height="420" fill="#f7fbf9"/>
    <rect x="24" y="24" width="592" height="372" rx="16" fill="#ffffff" stroke="#d7dfe4" stroke-width="2"/>
    <rect x="24" y="24" width="592" height="72" rx="16" fill="#02172c"/>
    <text x="48" y="66" fill="#ffffff" font-family="sans-serif" font-size="22" font-weight="700">CHỨNG TỪ MẪU · KHÔNG PHẢI GIAO DỊCH THẬT</text>
    <text x="48" y="136" fill="#081631" font-family="sans-serif" font-size="18" font-weight="700">${escapeXml(row.team_name)}</text>
    <text x="48" y="168" fill="#495c61" font-family="sans-serif" font-size="15">Nội dung: ${escapeXml(row.event?.name || '')}</text>
    <text x="48" y="218" fill="#00783f" font-family="sans-serif" font-size="30" font-weight="800">${new Intl.NumberFormat('vi-VN').format(row.payment_amount)} đ</text>
    <rect x="48" y="246" width="544" height="54" rx="10" fill="#eef8f3"/>
    <text x="66" y="279" fill="#081631" font-family="monospace" font-size="18" font-weight="700">ND: ${escapeXml(row.payment_ref || 'VT-DEMO')}</text>
    <text x="48" y="346" fill="#526377" font-family="sans-serif" font-size="14">Tệp xem trước cục bộ cho môi trường phát triển</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

export function buildSampleRegistrations(slug: string): {
  tournament: TournamentSummary;
  events: EventSummary[];
  rows: RegistrationRow[];
} | null {
  if (process.env.NODE_ENV !== 'development') return null;
  const details = previewDetails(slug);
  if (!details) return null;

  const events: EventSummary[] = details.events.map((ev) => ({
    id: ev.id,
    name: ev.nameVi,
    event_type: ev.eventType,
    registration_fee: ev.entryFee,
    max_entries: ev.maxEntries,
  }));

  const tournament: TournamentSummary = {
    id: details.id,
    slug: details.slug,
    name: details.nameVi,
    organizer_id: 'sample-org',
    status: details.status,
    start_date: details.startDate,
    end_date: details.endDate,
    venue: details.venueVi,
    address: details.addressVi,
    is_public: true,
  };

  const ev0 = events[0] ?? {
    id: 'md',
    name: 'Đôi nam',
    event_type: 'md' as const,
    registration_fee: 500000,
    max_entries: 32,
  };
  const ev1 = events[1] ?? ev0;
  const ev2 = events[2] ?? ev0;

  const rows: RegistrationRow[] = [
    {
      id: 'sample-reg-1',
      tournament_id: tournament.id,
      event_id: ev0.id,
      athlete_id: 'ath-1',
      partner_id: 'ath-2',
      partner_name: 'Trần Hoàng',
      team_name: 'Nguyễn Minh / Trần Hoàng',
      club: 'CLB Sao Mai',
      status: 'pending',
      payment_status: 'unpaid',
      payment_amount: ev0.registration_fee,
      payment_ref: 'VTDEMO104A9F2C',
      waitlist_expires_at: null,
      notes: 'Contact 0901234567',
      admin_notes: null,
      registered_at: '2026-12-15T09:12:00+07:00',
      reviewed_at: null,
      athlete: {
        id: 'ath-1',
        full_name: 'Nguyễn Minh',
        display_name: 'Nguyễn Minh',
        phone: '0901234567',
        email: 'minh.nguyen@example.com',
        club: 'CLB Sao Mai',
      },
      partner: {
        id: 'ath-2',
        full_name: 'Trần Hoàng',
        display_name: 'Trần Hoàng',
        phone: null,
        email: null,
        club: 'CLB Sao Mai',
      },
      event: ev0,
      proofs: [
        {
          id: 'proof-1',
          storage_path: 'sample://receipt-1',
          submitted_by: 'user-1',
          created_at: '2026-12-15T09:18:00+07:00',
          verified_at: null,
          verified_by: null,
        },
      ],
    },
    {
      id: 'sample-reg-2',
      tournament_id: tournament.id,
      event_id: ev1.id,
      athlete_id: 'ath-3',
      partner_id: null,
      partner_name: 'Quốc Bảo',
      team_name: 'Lê Ngọc Ánh / Quốc Bảo',
      club: 'CLB Thanh Xuân',
      status: 'pending',
      payment_status: 'unpaid',
      payment_amount: ev1.registration_fee,
      payment_ref: 'VTDEMO208B7E1D',
      waitlist_expires_at: null,
      notes: 'Contact 0912345678',
      admin_notes: null,
      registered_at: '2026-12-15T08:40:00+07:00',
      reviewed_at: null,
      athlete: {
        id: 'ath-3',
        full_name: 'Lê Ngọc Ánh',
        display_name: 'Lê Ngọc Ánh',
        phone: '0912345678',
        email: 'anh.le@example.com',
        club: 'CLB Thanh Xuân',
      },
      partner: null,
      event: ev1,
      proofs: [
        {
          id: 'proof-2b',
          storage_path: 'sample://receipt-2-updated',
          submitted_by: 'user-3',
          created_at: '2026-12-15T08:51:00+07:00',
          verified_at: null,
          verified_by: null,
        },
        {
          id: 'proof-2a',
          rejected_at: '2026-12-15T08:46:00+07:00',
          storage_path: 'sample://receipt-2-old',
          submitted_by: 'user-3',
          created_at: '2026-12-15T08:44:00+07:00',
          verified_at: null,
          verified_by: null,
        },
      ],
    },
    {
      id: 'sample-reg-3',
      tournament_id: tournament.id,
      event_id: ev0.id,
      athlete_id: 'ath-4',
      partner_id: 'ath-5',
      partner_name: 'Phạm Nam',
      team_name: 'Vũ Tuấn / Phạm Nam',
      club: 'CLB Cầu Giấy',
      status: 'approved',
      payment_status: 'paid',
      payment_amount: ev0.registration_fee,
      payment_ref: 'VTDEMO305C4D8E',
      waitlist_expires_at: null,
      notes: 'Contact 0987654321',
      admin_notes: null,
      registered_at: '2026-12-14T19:20:00+07:00',
      reviewed_at: '2026-12-14T20:05:00+07:00',
      athlete: {
        id: 'ath-4',
        full_name: 'Vũ Tuấn',
        display_name: 'Vũ Tuấn',
        phone: '0987654321',
        email: 'tuan.vu@example.com',
        club: 'CLB Cầu Giấy',
      },
      partner: {
        id: 'ath-5',
        full_name: 'Phạm Nam',
        display_name: 'Phạm Nam',
        phone: null,
        email: null,
        club: 'CLB Cầu Giấy',
      },
      event: ev0,
      proofs: [
        {
          id: 'proof-3',
          storage_path: 'sample://receipt-3',
          submitted_by: 'user-4',
          created_at: '2026-12-14T19:25:00+07:00',
          verified_at: '2026-12-14T20:05:00+07:00',
          verified_by: 'org-1',
        },
      ],
    },
    {
      id: 'sample-reg-4',
      tournament_id: tournament.id,
      event_id: ev0.id,
      athlete_id: 'ath-6',
      partner_id: null,
      partner_name: 'Đỗ Huy',
      team_name: 'Trần An / Đỗ Huy',
      club: null,
      status: 'pending',
      payment_status: 'unpaid',
      payment_amount: ev0.registration_fee,
      payment_ref: 'VTDEMO419E6A0B',
      waitlist_expires_at: '2026-12-15T11:30:00+07:00',
      notes: 'Contact 0977112233',
      admin_notes: null,
      registered_at: '2026-12-15T10:35:00+07:00',
      reviewed_at: null,
      athlete: {
        id: 'ath-6',
        full_name: 'Trần An',
        display_name: 'Trần An',
        phone: '0977112233',
        email: 'an.tran@example.com',
        club: null,
      },
      partner: null,
      event: ev0,
      proofs: [],
    },
    {
      id: 'sample-reg-5',
      tournament_id: tournament.id,
      event_id: ev2.id,
      athlete_id: 'ath-7',
      partner_id: null,
      partner_name: null,
      team_name: 'Đặng Linh Chi',
      club: 'CLB Hoàn Kiếm',
      status: 'rejected',
      payment_status: 'unpaid',
      payment_amount: ev2.registration_fee,
      payment_ref: 'VTDEMO521F3B7A',
      waitlist_expires_at: null,
      notes: 'Contact 0933445566',
      admin_notes: 'Ảnh biên lai bị cắt mất mã giao dịch và số tiền chuyển.',
      registered_at: '2026-12-14T15:10:00+07:00',
      reviewed_at: '2026-12-14T16:00:00+07:00',
      athlete: {
        id: 'ath-7',
        full_name: 'Đặng Linh Chi',
        display_name: 'Đặng Linh Chi',
        phone: '0933445566',
        email: 'chi.dang@example.com',
        club: 'CLB Hoàn Kiếm',
      },
      partner: null,
      event: ev2,
      proofs: [
        {
          id: 'proof-5',
          rejected_at: '2026-12-14T16:00:00+07:00',
          storage_path: 'sample://receipt-5',
          submitted_by: 'user-7',
          created_at: '2026-12-14T15:14:00+07:00',
          verified_at: null,
          verified_by: null,
        },
      ],
    },
  ];

  for (const [i, team_name] of ['Lê Sơn / Gia Bảo', 'Tùng / Phúc', 'Quang / Việt'].entries()) {
    rows.push({
      ...rows[2],
      id: 'extra-' + i,
      team_name,
      club: ['CLB Quận 1', 'CLB Sao Mai', 'CLB Tân Bình'][i],
      athlete: null,
      partner: null,
      partner_name: null,
      athlete_id: 'extra-' + i,
      partner_id: null,
      notes: null,
      proofs: [],
      payment_ref: 'VTDEMO00' + i,
    });
  }
  return { tournament, events, rows };
}
