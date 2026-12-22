'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  CalendarDays,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock3,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileCheck2,
  LoaderCircle,
  MapPin,
  Pencil,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Shuffle,
  Trash2,
  UserPlus,
  UsersRound,
  X,
  XCircle,
} from 'lucide-react';
import TieredPairingPanel from './TieredPairingPanel';
import {
  getEventPairingConfig,
  isTieredPairingEvent,
  PAIRING_PRESETS,
  type CommittedPairItem,
  type PairingMode,
  type PairingPreset,
  type TierCode,
} from './tieredPairing';
import { useAuth } from '@/lib/context/AuthContext';
import { useLanguage } from '@/i18n';
import { PublicLayout } from '@/components/home/PublicLayout';
import { dates } from '@/components/home/tournaments';
import base from '@/components/home/home.module.css';
import s from './registrations.module.css';
import {
  buildSampleReceiptDataUrl,
  buildSampleRegistrations,
  computeReconciliationStats,
  createShortSignedReceiptUrl,
  extractContactPhone,
  filterRegistrations,
  getPaymentReviewState,
  hasPendingReceipt,
  reviewable,
  loadOrganizerRegistrations,
  mapReconciliationError,
  submitRegistrationReview,
  type EventSummary,
  type ProofItem,
  type RegistrationRow,
  type ReviewFilter,
  type TournamentSummary,
} from './reconciliation';
import {
  confirmManualRegistration,
  deleteRegistrationEntry,
  isDoublesEvent,
  isManualPendingUnpaid,
  isManualRegistration,
  parseBulkManualEntries,
  submitManualEntries,
  updateRegistrationEntry,
  type ManualEntryInput,
  type ManualSettlement,
} from './manualEntries';

type AccessState = 'loading' | 'offline' | 'unauthenticated' | 'not_found' | 'forbidden' | 'ready';

type ReceiptDialogState = {
  row: RegistrationRow;
  proofIndex: number;
  signedUrl: string;
  loadingUrl: boolean;
  urlError: string;
};

const formatCurrency = (amount: number) =>
  `${new Intl.NumberFormat('vi-VN').format(Number(amount || 0))} đ`;

const formatDateTime = (value: string, en: boolean) => {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return '—';
  return new Date(timestamp).toLocaleString(en ? 'en-GB' : 'vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

export default function RegistrationsPage({ preview = false }: { preview?: boolean }) {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const { locale } = useLanguage();
  const en = locale === 'en';
  const { user, isLoading: authLoading } = useAuth();
  const tr = useCallback((vi: string, eng: string) => (en ? eng : vi), [en]);

  const [accessState, setAccessState] = useState<AccessState>('loading');
  const [tournament, setTournament] = useState<TournamentSummary | null>(null);
  const [events, setEvents] = useState<EventSummary[]>([]);
  const [rows, setRows] = useState<RegistrationRow[]>([]);
  const [viewerRole, setViewerRole] = useState<'admin' | 'organizer'>('organizer');

  const [query, setQuery] = useState('');
  const [eventFilter, setEventFilter] = useState('all');
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>('all');

  const [notice, setNotice] = useState('');
  const [errorAlert, setErrorAlert] = useState('');
  const [busyId, setBusyId] = useState('');
  const [openingProofId, setOpeningProofId] = useState('');
  const [copiedRef, setCopiedRef] = useState('');

  const [receiptDialog, setReceiptDialog] = useState<ReceiptDialogState | null>(null);
  const [rejectTarget, setRejectTarget] = useState<RegistrationRow | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectValidation, setRejectValidation] = useState('');
  const [mutationRevision, setMutationRevision] = useState(0);

  const [editTarget, setEditTarget] = useState<RegistrationRow | null>(null);
  const [editEventId, setEditEventId] = useState('');
  const [editAthleteName, setEditAthleteName] = useState('');
  const [editPartnerName, setEditPartnerName] = useState('');
  const [editTier, setEditTier] = useState('');
  const [editClub, setEditClub] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editAdminNotes, setEditAdminNotes] = useState('');
  const [editValidation, setEditValidation] = useState('');

  const [deleteTarget, setDeleteTarget] = useState<RegistrationRow | null>(null);
  const [deleteValidation, setDeleteValidation] = useState('');

  const [manualOpen, setManualOpen] = useState(false);
  const [workspaceTab, setWorkspaceTab] = useState<'registrations' | 'pairing'>('registrations');
  const [requestedEventId, setRequestedEventId] = useState('');
  const [manualMode, setManualMode] = useState<'single' | 'bulk'>('single');
  const [manualEventId, setManualEventId] = useState('');
  const [manualSettlement, setManualSettlement] = useState<ManualSettlement>('paid');
  const [manualAthlete, setManualAthlete] = useState('');
  const [manualPartner, setManualPartner] = useState('');
  const [manualTier, setManualTier] = useState('');
  const [manualClub, setManualClub] = useState('');
  const [manualPhone, setManualPhone] = useState('');
  const [manualNote, setManualNote] = useState('');
  const [manualBulkText, setManualBulkText] = useState('');
  const [manualDefaultClub, setManualDefaultClub] = useState('');
  const [manualBusy, setManualBusy] = useState(false);
  const [manualError, setManualError] = useState('');
  const [previewEventOverrides, setPreviewEventOverrides] = useState<
    Record<
      string,
      { pairing_mode: PairingMode; pairing_preset: PairingPreset; avoid_same_club: boolean }
    >
  >({});

  const receiptDialogRef = useRef<HTMLDialogElement>(null);
  const rejectDialogRef = useRef<HTMLDialogElement>(null);
  const editDialogRef = useRef<HTMLDialogElement>(null);
  const deleteDialogRef = useRef<HTMLDialogElement>(null);
  const appliedAddParamRef = useRef(false);
  const appliedTabParamRef = useRef(false);
  const hasLoadedOnceRef = useRef(false);

  useEffect(() => {
    hasLoadedOnceRef.current = false;
  }, [slug, user?.id]);

  const load = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!slug) {
        setAccessState('not_found');
        return;
      }

      if (preview) {
        const sample = buildSampleRegistrations(slug);
        if (!sample) {
          setAccessState('not_found');
          return;
        }
        setTournament(sample.tournament);
        setEvents(sample.events);
        setRows(
          JSON.parse(localStorage.getItem('vt-preview-reg:v2:' + slug) || 'null') ?? sample.rows
        );
        try {
          setPreviewEventOverrides(
            JSON.parse(localStorage.getItem('vt-preview-events:v1:' + slug) || 'null') ?? {}
          );
        } catch {
          setPreviewEventOverrides({});
        }
        setViewerRole('organizer');
        hasLoadedOnceRef.current = true;
        setAccessState('ready');
        return;
      }

      if (authLoading) return;

      if (!options?.silent && !hasLoadedOnceRef.current) {
        setAccessState('loading');
      }
      setErrorAlert('');

      try {
        const res = await loadOrganizerRegistrations(slug);
        if (res.status !== 'ready') {
          setTournament(null);
          setEvents([]);
          setRows([]);
          setAccessState(res.status);
          return;
        }
        setTournament(res.tournament);
        setEvents(res.events);
        setRows(res.rows);
        setViewerRole(res.role);
        hasLoadedOnceRef.current = true;
        setAccessState('ready');
      } catch (err) {
        setErrorAlert(mapReconciliationError(err, en));
        setAccessState('ready');
      }
    },
    [slug, preview, authLoading, en]
  );

  useEffect(() => {
    void load();
  }, [load, user?.id]);

  const effectiveEvents = useMemo(() => {
    if (!preview) return events;
    return events.map((ev) => {
      const ov = previewEventOverrides[ev.id];
      if (!ov) return ev;
      return {
        ...ev,
        stage_configs: { ...(ev.stage_configs ?? {}), ...ov },
      };
    });
  }, [events, preview, previewEventOverrides]);

  const effectiveRows = useMemo(() => {
    if (!preview) return rows;
    const byId = new Map(effectiveEvents.map((ev) => [ev.id, ev]));
    return rows.map((row) => ({
      ...row,
      event: byId.get(row.event_id) ?? row.event,
    }));
  }, [rows, preview, effectiveEvents]);

  useEffect(() => {
    if (accessState !== 'ready' || effectiveEvents.length === 0) return;

    const searchParams =
      typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    const requestedEvent = searchParams?.get('event') || '';

    if (requestedEvent && effectiveEvents.some((ev) => ev.id === requestedEvent)) {
      setRequestedEventId(requestedEvent);
    }

    if (!manualEventId || !effectiveEvents.some((ev) => ev.id === manualEventId)) {
      const nextEvent =
        (requestedEvent && effectiveEvents.find((ev) => ev.id === requestedEvent)?.id) ||
        effectiveEvents[0].id;
      setManualEventId(nextEvent);
    }

    if (!appliedAddParamRef.current && searchParams) {
      appliedAddParamRef.current = true;
      if (searchParams.get('add') === '1') {
        setManualOpen(true);
      }
      if (requestedEvent && effectiveEvents.some((ev) => ev.id === requestedEvent)) {
        setManualEventId(requestedEvent);
      }
    }

    if (!appliedTabParamRef.current && searchParams) {
      appliedTabParamRef.current = true;
      if (
        searchParams.get('tab') === 'pairing' &&
        effectiveEvents.some((ev) => isDoublesEvent(ev.event_type))
      ) {
        setWorkspaceTab('pairing');
      }
    }
  }, [accessState, effectiveEvents, manualEventId]);

  useEffect(() => {
    if (!copiedRef) return;
    const timer = setTimeout(() => setCopiedRef(''), 1800);
    return () => clearTimeout(timer);
  }, [copiedRef]);

  useEffect(() => {
    const el = receiptDialogRef.current;
    if (!receiptDialog || !el) return;
    if (typeof el.showModal === 'function') {
      if (!el.open) el.showModal();
    } else {
      el.setAttribute('open', '');
    }
  }, [receiptDialog]);

  useEffect(() => {
    const el = rejectDialogRef.current;
    if (!rejectTarget || !el) return;
    if (typeof el.showModal === 'function') {
      if (!el.open) el.showModal();
    } else {
      el.setAttribute('open', '');
    }
  }, [rejectTarget]);

  useEffect(() => {
    const el = editDialogRef.current;
    if (!editTarget || !el) return;
    if (typeof el.showModal === 'function') {
      if (!el.open) el.showModal();
    } else {
      el.setAttribute('open', '');
    }
  }, [editTarget]);

  useEffect(() => {
    const el = deleteDialogRef.current;
    if (!deleteTarget || !el) return;
    if (typeof el.showModal === 'function') {
      if (!el.open) el.showModal();
    } else {
      el.setAttribute('open', '');
    }
  }, [deleteTarget]);

  const stats = useMemo(() => computeReconciliationStats(effectiveRows), [effectiveRows]);

  useEffect(() => {
    if (preview && accessState === 'ready' && tournament?.slug === slug)
      localStorage.setItem('vt-preview-reg:v2:' + slug, JSON.stringify(rows));
  }, [rows, slug, preview, accessState, tournament]);
  const filterCounts = useMemo(() => {
    let paid = 0;
    let awaiting = 0;
    let rejected = 0;
    for (const row of effectiveRows) {
      const state = getPaymentReviewState(row);
      if (state === 'paid') paid += 1;
      else if (state === 'awaiting_receipt') awaiting += 1;
      if (row.status === 'rejected' || row.status === 'withdrawn') rejected += 1;
    }
    return {
      all: effectiveRows.length,
      waived: effectiveRows.filter((r) => getPaymentReviewState(r) === 'waived').length,
      pending_review: stats.pendingReceipts,
      paid,
      awaiting_receipt: awaiting,
      rejected,
    };
  }, [effectiveRows, stats.pendingReceipts]);

  const filtered = useMemo(
    () =>
      filterRegistrations(effectiveRows, {
        query,
        eventId: eventFilter,
        reviewFilter,
      }),
    [effectiveRows, query, eventFilter, reviewFilter]
  );

  const selectedManualEvent = useMemo(
    () => effectiveEvents.find((ev) => ev.id === manualEventId) ?? effectiveEvents[0] ?? null,
    [effectiveEvents, manualEventId]
  );

  const hasDoublesEvents = useMemo(
    () => effectiveEvents.some((ev) => isDoublesEvent(ev.event_type)),
    [effectiveEvents]
  );

  const tieredEventsCount = useMemo(
    () => effectiveEvents.filter((ev) => isTieredPairingEvent(ev)).length,
    [effectiveEvents]
  );

  const manualEventIsDoubles = isDoublesEvent(selectedManualEvent?.event_type);
  const manualEventConfig = useMemo(
    () => getEventPairingConfig(selectedManualEvent),
    [selectedManualEvent]
  );
  const manualEventTiered = isTieredPairingEvent(selectedManualEvent);
  const manualNeedsPartner = manualEventIsDoubles && !manualEventTiered;
  const manualPresetConfig = PAIRING_PRESETS[manualEventConfig.preset];

  const selectedEditEvent = useMemo(
    () => effectiveEvents.find((ev) => ev.id === editEventId) ?? editTarget?.event ?? null,
    [effectiveEvents, editEventId, editTarget]
  );
  const editEventConfig = useMemo(
    () => getEventPairingConfig(selectedEditEvent),
    [selectedEditEvent]
  );
  const editEventTiered = isTieredPairingEvent(selectedEditEvent);
  const editNeedsPartner = isDoublesEvent(selectedEditEvent?.event_type) && !editEventTiered;
  const editPresetConfig = PAIRING_PRESETS[editEventConfig.preset];

  const parsedBulkRows = useMemo(
    () =>
      parseBulkManualEntries(manualBulkText, manualNeedsPartner, manualDefaultClub, {
        allowTier: manualEventTiered,
        isMixed: selectedManualEvent?.event_type === 'xd',
      }),
    [
      manualBulkText,
      manualNeedsPartner,
      manualDefaultClub,
      manualEventTiered,
      selectedManualEvent?.event_type,
    ]
  );

  const validBulkRows = useMemo(
    () => parsedBulkRows.filter((row) => row.error === null),
    [parsedBulkRows]
  );

  const invalidBulkCount = parsedBulkRows.length - validBulkRows.length;

  function buildPreviewManualRows(
    targetEvent: EventSummary,
    entries: ManualEntryInput[],
    settlement: ManualSettlement,
    note: string
  ): RegistrationRow[] {
    const nowIso = new Date().toISOString();
    const isDoubles = isDoublesEvent(targetEvent.event_type);
    const isTiered = isTieredPairingEvent(targetEvent);
    const needsPartner = isDoubles && !isTiered;
    const fee = Number(targetEvent.registration_fee || 0);
    const approved = settlement !== 'pending';
    const paymentStatus: RegistrationRow['payment_status'] =
      settlement === 'waived'
        ? 'waived'
        : settlement === 'paid'
          ? fee === 0
            ? 'waived'
            : 'paid'
          : fee === 0
            ? 'waived'
            : 'unpaid';
    const paymentAmount = settlement === 'waived' ? 0 : fee;

    return entries.map((item, idx) => {
      const uid = `manual-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`;
      const cleanName = item.athleteName.trim();
      const cleanPartner = needsPartner ? item.partnerName?.trim() || null : null;
      const cleanClub = item.club?.trim() || null;
      const cleanPhone = item.phone?.trim() || null;
      const teamName = cleanPartner ? `${cleanName} / ${cleanPartner}` : cleanName;

      return {
        id: `preview-${uid}`,
        tournament_id: tournament?.id || '',
        event_id: targetEvent.id,
        athlete_id: `ath-${uid}`,
        partner_id: cleanPartner ? `partner-${uid}` : null,
        partner_name: cleanPartner,
        team_name: teamName,
        club: cleanClub,
        status: approved ? 'approved' : 'pending',
        payment_status: paymentStatus,
        payment_amount: paymentAmount,
        payment_ref: `MANPRV${String(Date.now()).slice(-6)}${idx}`,
        waitlist_expires_at: null,
        notes: cleanPhone ? `BTC thêm thủ công · Contact ${cleanPhone}` : 'BTC thêm thủ công',
        admin_notes: note.trim() || null,
        pairing_tier: isTiered ? (item.pairingTier ?? null) : null,
        paired_entry_id: null,
        registered_at: nowIso,
        reviewed_at: approved ? nowIso : null,
        athlete: {
          id: `ath-${uid}`,
          full_name: cleanName,
          display_name: cleanName,
          phone: cleanPhone,
          email: null,
          club: cleanClub,
        },
        partner: cleanPartner
          ? {
              id: `partner-${uid}`,
              full_name: cleanPartner,
              display_name: cleanPartner,
              phone: null,
              email: null,
              club: cleanClub,
            }
          : null,
        event: targetEvent,
        proofs: [],
      };
    });
  }

  async function saveManualBatch(entries: ManualEntryInput[]) {
    if (!selectedManualEvent || manualBusy) return;
    setManualError('');
    setNotice('');
    setErrorAlert('');
    setManualBusy(true);

    try {
      if (preview) {
        const added = buildPreviewManualRows(
          selectedManualEvent,
          entries,
          manualSettlement,
          manualNote
        );
        setRows((prev) => [...added, ...prev]);
      } else {
        await submitManualEntries({
          eventId: selectedManualEvent.id,
          entries,
          settlement: manualSettlement,
          note: manualNote,
        });
        await load({ silent: true });
      }

      setNotice(
        manualSettlement === 'pending'
          ? tr(
              `Đã thêm ${entries.length} hồ sơ ở trạng thái chờ thu lệ phí.`,
              `Added ${entries.length} manual registration(s) awaiting fee confirmation.`
            )
          : tr(
              `Đã thêm ${entries.length} VĐV/đội và duyệt thẳng vào danh sách thi đấu.`,
              `Added and approved ${entries.length} entry/entries into the tournament roster.`
            )
      );

      if (manualMode === 'single') {
        setManualAthlete('');
        setManualPartner('');
        setManualTier('');
        setManualPhone('');
      } else {
        setManualBulkText('');
      }
      setManualNote('');
    } catch (err) {
      setManualError(mapReconciliationError(err, en));
    } finally {
      setManualBusy(false);
    }
  }

  async function handleManualSingleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedManualEvent) return;
    const athleteName = manualAthlete.trim();
    const partnerName = manualPartner.trim();
    if (!athleteName) {
      setManualError(tr('Vui lòng nhập tên VĐV chính.', 'Please enter the primary player name.'));
      return;
    }
    if (manualNeedsPartner && !partnerName) {
      setManualError(
        tr('Nội dung đánh đôi cần có tên đồng đội.', 'Doubles events require a partner name.')
      );
      return;
    }
    if (manualNeedsPartner && partnerName.toLowerCase() === athleteName.toLowerCase()) {
      setManualError(
        tr('Tên hai VĐV trong cặp đang trùng nhau.', 'Partner name matches primary player name.')
      );
      return;
    }

    await saveManualBatch([
      {
        athleteName,
        partnerName: manualNeedsPartner ? partnerName : undefined,
        club: manualClub.trim() || undefined,
        phone: manualPhone.trim() || undefined,
        pairingTier: manualEventTiered && manualTier ? (manualTier as TierCode) : undefined,
      },
    ]);
  }

  async function handleManualBulkSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedManualEvent) return;
    if (parsedBulkRows.length === 0) {
      setManualError(
        tr(
          'Hãy dán ít nhất một dòng VĐV hoặc cặp đôi.',
          'Paste at least one player or doubles line.'
        )
      );
      return;
    }
    if (invalidBulkCount > 0) {
      setManualError(
        tr(
          `Có ${invalidBulkCount} dòng chưa đúng định dạng (thiếu tên bạn đôi hoặc trùng tên). Hãy sửa trước khi nhập.`,
          `${invalidBulkCount} line(s) have errors. Fix them in the input box before importing.`
        )
      );
      return;
    }

    await saveManualBatch(
      validBulkRows.map((row) => ({
        athleteName: row.athleteName,
        partnerName: manualNeedsPartner ? row.partnerName : undefined,
        club: row.club || undefined,
        phone: row.phone || undefined,
        pairingTier: manualEventTiered ? row.pairingTier : undefined,
      }))
    );
  }

  async function handleManualConfirm(row: RegistrationRow, waive: boolean) {
    if (busyId) return;
    setBusyId(row.id);
    setNotice('');
    setErrorAlert('');

    try {
      if (preview) {
        const nowIso = new Date().toISOString();
        const fee = Number(row.event?.registration_fee ?? row.payment_amount ?? 0);
        setRows((prev) =>
          prev.map((item) =>
            item.id === row.id
              ? {
                  ...item,
                  status: 'approved',
                  payment_status: waive || fee === 0 ? 'waived' : 'paid',
                  payment_amount: waive ? 0 : fee,
                  reviewed_at: nowIso,
                }
              : item
          )
        );
        setNotice(
          waive
            ? tr(
                'Đã miễn lệ phí và duyệt đội vào danh sách (xem trước).',
                'Fee waived and entry approved (preview).'
              )
            : tr(
                'Đã xác nhận thu lệ phí và duyệt đội vào danh sách (xem trước).',
                'Fee confirmed and entry approved (preview).'
              )
        );
        return;
      }

      await confirmManualRegistration({ registrationId: row.id, approve: true, waive });
      setNotice(
        waive
          ? tr(
              'Đã duyệt miễn lệ phí và đưa đội vào danh sách thi đấu.',
              'Fee waived and official entry created.'
            )
          : tr(
              'Đã xác nhận thu lệ phí và đưa đội vào danh sách thi đấu.',
              'Payment confirmed and official entry created.'
            )
      );
      await load({ silent: true });
    } catch (err) {
      setErrorAlert(mapReconciliationError(err, en));
    } finally {
      setBusyId('');
    }
  }

  function closeReceiptDialog() {
    if (receiptDialogRef.current?.open && typeof receiptDialogRef.current.close === 'function') {
      receiptDialogRef.current.close();
    }
    setReceiptDialog(null);
  }

  function closeRejectDialog() {
    if (rejectDialogRef.current?.open && typeof rejectDialogRef.current.close === 'function') {
      rejectDialogRef.current.close();
    }
    setRejectTarget(null);
    setRejectReason('');
    setRejectValidation('');
  }

  function closeEditDialog() {
    if (editDialogRef.current?.open && typeof editDialogRef.current.close === 'function') {
      editDialogRef.current.close();
    }
    setEditTarget(null);
    setEditEventId('');
    setEditAthleteName('');
    setEditPartnerName('');
    setEditTier('');
    setEditClub('');
    setEditPhone('');
    setEditAdminNotes('');
    setEditValidation('');
  }

  function closeDeleteDialog() {
    if (deleteDialogRef.current?.open && typeof deleteDialogRef.current.close === 'function') {
      deleteDialogRef.current.close();
    }
    setDeleteTarget(null);
    setDeleteValidation('');
  }

  function startEdit(row: RegistrationRow) {
    closeReceiptDialog();
    closeRejectDialog();
    closeDeleteDialog();
    const rowTiered = isTieredPairingEvent(row.event);
    const rowNeedsPartner = isDoublesEvent(row.event?.event_type) && !rowTiered;
    const primaryFallback = rowNeedsPartner
      ? row.team_name.split('/')[0]?.trim() || row.team_name
      : row.team_name;
    setEditTarget(row);
    setEditEventId(row.event_id);
    setEditAthleteName(row.athlete?.full_name || primaryFallback || '');
    setEditPartnerName(row.partner?.full_name || row.partner_name || '');
    setEditTier(row.pairing_tier || '');
    setEditClub(row.club || row.athlete?.club || '');
    setEditPhone(extractContactPhone(row));
    setEditAdminNotes(row.admin_notes || '');
    setEditValidation('');
  }

  function startDelete(row: RegistrationRow) {
    closeReceiptDialog();
    closeRejectDialog();
    closeEditDialog();
    setDeleteTarget(row);
    setDeleteValidation('');
  }

  async function handleConfirmEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editTarget || busyId) return;

    const cleanName = editAthleteName.trim();
    const cleanPartner = editNeedsPartner ? editPartnerName.trim() : '';
    const cleanClub = editClub.trim() || null;
    const cleanPhone = editPhone.trim().replace(/[\s.-]+/g, '') || null;
    const cleanAdminNotes = editAdminNotes.trim() || null;
    const targetEv = selectedEditEvent ?? editTarget.event;
    const targetEventId = targetEv?.id || editTarget.event_id;
    const validTiers = new Set<string>(editPresetConfig.tiers);
    const cleanTier =
      editEventTiered && editTier && validTiers.has(editTier) ? (editTier as TierCode) : null;

    if (!cleanName) {
      setEditValidation(tr('Họ tên VĐV không được để trống.', 'Player name cannot be empty.'));
      return;
    }
    if (editNeedsPartner && !cleanPartner) {
      setEditValidation(
        tr(
          'Nội dung đôi cố định bắt buộc có tên đồng đội.',
          'Fixed doubles require a partner name.'
        )
      );
      return;
    }
    if (editNeedsPartner && cleanPartner.toLowerCase() === cleanName.toLowerCase()) {
      setEditValidation(
        tr('Tên hai VĐV trong cặp đang trùng nhau.', 'Partner name matches primary player name.')
      );
      return;
    }

    setBusyId(editTarget.id);
    setNotice('');
    setErrorAlert('');
    setEditValidation('');

    try {
      if (preview) {
        const teamName = cleanPartner ? `${cleanName} / ${cleanPartner}` : cleanName;
        const notes = isManualRegistration(editTarget)
          ? cleanPhone
            ? `BTC thêm thủ công · Contact ${cleanPhone}`
            : 'BTC thêm thủ công'
          : cleanPhone
            ? `Contact ${cleanPhone}`
            : null;
        const oldEventId = editTarget.event_id;
        const eventChanged = targetEventId !== oldEventId;

        const nextRows = rows.map((item) => {
          if (item.id !== editTarget.id) return item;
          const nextFee =
            eventChanged && ['pending', 'waitlisted'].includes(item.status)
              ? Number(targetEv?.registration_fee ?? item.payment_amount ?? 0)
              : item.payment_amount;
          const nextPayStatus: RegistrationRow['payment_status'] =
            eventChanged && ['pending', 'waitlisted'].includes(item.status)
              ? nextFee === 0
                ? 'waived'
                : item.payment_status === 'waived'
                  ? 'unpaid'
                  : item.payment_status
              : item.payment_status;
          return {
            ...item,
            event_id: targetEventId,
            event: targetEv ?? item.event,
            partner_name: editNeedsPartner ? cleanPartner : null,
            partner: editNeedsPartner
              ? {
                  id: item.partner?.id || `partner-${item.id}`,
                  full_name: cleanPartner,
                  display_name: cleanPartner,
                  phone: item.partner?.phone || null,
                  email: item.partner?.email || null,
                  club: cleanClub,
                }
              : null,
            partner_id: editNeedsPartner ? item.partner_id : null,
            team_name: teamName,
            club: cleanClub,
            notes,
            admin_notes: cleanAdminNotes,
            pairing_tier: cleanTier,
            payment_amount: nextFee,
            payment_status: nextPayStatus,
            athlete: item.athlete
              ? {
                  ...item.athlete,
                  full_name: cleanName,
                  display_name: cleanName,
                  phone: cleanPhone,
                  club: cleanClub,
                }
              : {
                  id: item.athlete_id,
                  full_name: cleanName,
                  display_name: cleanName,
                  phone: cleanPhone,
                  email: null,
                  club: cleanClub,
                },
          };
        });
        setRows(nextRows);

        if (typeof window !== 'undefined' && slug) {
          try {
            const stored = JSON.parse(
              localStorage.getItem('vt-preview-entries:v1:' + slug) || 'null'
            ) as Record<string, CommittedPairItem[]> | null;
            if (stored?.[oldEventId]) {
              const rowByAthlete = new Map(nextRows.map((r) => [r.athlete_id, r]));
              stored[oldEventId] = stored[oldEventId]
                .filter(
                  (entry) => !(eventChanged && entry.athleteIds.includes(editTarget.athlete_id))
                )
                .map((entry) => {
                  if (!entry.athleteIds.includes(editTarget.athlete_id)) return entry;
                  const members = entry.athleteIds
                    .map((aid) => rowByAthlete.get(aid))
                    .filter((r): r is RegistrationRow => Boolean(r));
                  if (members.length < 2) return entry;
                  const c1 = members[0].club || members[0].athlete?.club || null;
                  const c2 = members[1].club || members[1].athlete?.club || null;
                  const pairClub =
                    c1 && c2
                      ? c1.toLowerCase() === c2.toLowerCase()
                        ? c1
                        : `${c1} / ${c2}`
                      : c1 || c2 || null;
                  return {
                    ...entry,
                    name: members.map((m) => m.athlete?.full_name || m.team_name).join(' / '),
                    club: pairClub,
                  };
                });
              localStorage.setItem('vt-preview-entries:v1:' + slug, JSON.stringify(stored));
            }
          } catch {
            // ignore local preview write failure
          }
        }

        setMutationRevision((n) => n + 1);
        closeEditDialog();
        setNotice(
          tr(
            `Đã cập nhật thông tin VĐV "${teamName}" (bản xem trước).`,
            `Updated athlete "${teamName}" (preview).`
          )
        );
        return;
      }

      const res = await updateRegistrationEntry({
        registrationId: editTarget.id,
        athleteName: cleanName,
        partnerName: editNeedsPartner ? cleanPartner : null,
        club: cleanClub,
        phone: cleanPhone,
        eventId: targetEventId,
        pairingTier: cleanTier,
        adminNotes: cleanAdminNotes,
      });

      setMutationRevision((n) => n + 1);
      closeEditDialog();
      setNotice(
        tr(
          `Đã cập nhật thông tin VĐV / đội "${res.team_name}".`,
          `Updated player / team "${res.team_name}".`
        )
      );
      await load({ silent: true });
    } catch (err) {
      const msg = mapReconciliationError(err, en);
      setEditValidation(msg);
      setErrorAlert(msg);
    } finally {
      setBusyId('');
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget || busyId) return;
    setBusyId(deleteTarget.id);
    setNotice('');
    setErrorAlert('');
    setDeleteValidation('');

    try {
      if (preview) {
        const target = deleteTarget;
        setRows((prev) =>
          prev
            .filter((item) => item.id !== target.id)
            .map((item) =>
              target.paired_entry_id && item.paired_entry_id === target.paired_entry_id
                ? { ...item, paired_entry_id: null }
                : item
            )
        );

        if (typeof window !== 'undefined' && slug) {
          try {
            const stored = JSON.parse(
              localStorage.getItem('vt-preview-entries:v1:' + slug) || 'null'
            ) as Record<string, CommittedPairItem[]> | null;
            if (stored?.[target.event_id]) {
              stored[target.event_id] = stored[target.event_id].filter(
                (entry) => !entry.athleteIds.includes(target.athlete_id)
              );
              localStorage.setItem('vt-preview-entries:v1:' + slug, JSON.stringify(stored));
            }
          } catch {
            // ignore local preview write failure
          }
        }

        setMutationRevision((n) => n + 1);
        closeDeleteDialog();
        setNotice(
          tr(
            `Đã xóa hồ sơ "${target.team_name}" (bản xem trước).`,
            `Deleted "${target.team_name}" (preview).`
          )
        );
        return;
      }

      const res = await deleteRegistrationEntry(deleteTarget.id);
      const deletedName = deleteTarget.team_name;
      setMutationRevision((n) => n + 1);
      closeDeleteDialog();
      setNotice(
        res.unpaired_entry_id
          ? tr(
              `Đã xóa "${deletedName}" và tách cặp đôi để VĐV còn lại quay về danh sách chờ ghép.`,
              `Deleted "${deletedName}" and returned the partner to the unpaired pool.`
            )
          : tr(`Đã xóa hồ sơ "${deletedName}".`, `Deleted "${deletedName}".`)
      );
      await load({ silent: true });
    } catch (err) {
      const msg = mapReconciliationError(err, en);
      setDeleteValidation(msg);
      setErrorAlert(msg);
    } finally {
      setBusyId('');
    }
  }

  async function resolveProofUrl(row: RegistrationRow, proof: ProofItem): Promise<string> {
    if (preview && proof.storage_path.startsWith('sample://')) {
      return buildSampleReceiptDataUrl(row);
    }
    return createShortSignedReceiptUrl(proof.storage_path);
  }

  async function openReceiptPreview(row: RegistrationRow, proofIndex = 0) {
    const proof = row.proofs[proofIndex];
    if (!proof) return;

    setOpeningProofId(row.id);
    setErrorAlert('');
    setReceiptDialog({
      row,
      proofIndex,
      signedUrl: '',
      loadingUrl: true,
      urlError: '',
    });

    try {
      const signedUrl = await resolveProofUrl(row, proof);
      setReceiptDialog((prev) =>
        prev && prev.row.id === row.id && prev.proofIndex === proofIndex
          ? { ...prev, signedUrl, loadingUrl: false, urlError: '' }
          : prev
      );
    } catch (err) {
      const message = mapReconciliationError(err, en);
      setErrorAlert(message);
      setReceiptDialog((prev) =>
        prev && prev.row.id === row.id && prev.proofIndex === proofIndex
          ? { ...prev, loadingUrl: false, urlError: message }
          : prev
      );
    } finally {
      setOpeningProofId('');
    }
  }

  async function handleApprove(row: RegistrationRow) {
    if (busyId || !reviewable(row)) return;
    setBusyId(row.id);
    setNotice('');
    setErrorAlert('');

    try {
      if (preview) {
        const nowIso = new Date().toISOString();
        setRows((prev) =>
          prev.map((item) =>
            item.id === row.id
              ? {
                  ...item,
                  status: 'approved',
                  payment_status: item.payment_status === 'waived' ? 'waived' : 'paid',
                  reviewed_at: nowIso,
                  proofs: item.proofs.map((p) =>
                    p.verified_at || p.rejected_at ? p : { ...p, verified_at: nowIso }
                  ),
                }
              : item
          )
        );
        closeReceiptDialog();
        setNotice(
          row.payment_status === 'waived'
            ? tr('Đã duyệt hồ sơ miễn phí.', 'Free entry approved.')
            : tr(
                'Đã xác nhận thanh toán và duyệt đăng ký (bản xem trước).',
                'Payment confirmed and registration approved (preview).'
              )
        );
        return;
      }

      await submitRegistrationReview({ registrationId: row.id, approve: true, note: null });
      closeReceiptDialog();
      setNotice(
        row.payment_status === 'waived'
          ? tr('Đã duyệt hồ sơ miễn phí.', 'Free entry approved.')
          : tr(
              'Đã xác nhận tiền về, cập nhật trạng thái đã thanh toán và đưa đội vào danh sách thi đấu.',
              'Payment confirmed, registration approved, and official entry created.'
            )
      );
      await load({ silent: true });
    } catch (err) {
      setErrorAlert(mapReconciliationError(err, en));
    } finally {
      setBusyId('');
    }
  }

  function startReject(row: RegistrationRow) {
    closeReceiptDialog();
    setRejectTarget(row);
    setRejectReason('');
    setRejectValidation('');
  }

  async function handleConfirmReject(e: React.FormEvent) {
    e.preventDefault();
    if (!rejectTarget || busyId) return;
    const cleanReason = rejectReason.trim();
    if (cleanReason.length < 4) {
      setRejectValidation(
        tr(
          'Vui lòng nhập lý do từ chối (tối thiểu 4 ký tự) để VĐV biết hướng xử lý.',
          'Please provide a rejection reason (at least 4 characters).'
        )
      );
      return;
    }

    setBusyId(rejectTarget.id);
    setNotice('');
    setErrorAlert('');
    setRejectValidation('');

    try {
      if (preview) {
        const nowIso = new Date().toISOString();
        const targetId = rejectTarget.id;
        setRows((prev) =>
          prev.map((item) =>
            item.id === targetId
              ? {
                  ...item,
                  status: 'rejected',

                  admin_notes: cleanReason,
                  reviewed_at: nowIso,
                }
              : item
          )
        );
        closeRejectDialog();
        setNotice(
          tr(
            'Đã ghi nhận từ chối biên lai và lưu lý do (bản xem trước).',
            'Receipt rejected and reason saved (preview).'
          )
        );
        return;
      }

      if (isManualPendingUnpaid(rejectTarget)) {
        await confirmManualRegistration({
          registrationId: rejectTarget.id,
          approve: false,
          note: cleanReason,
        });
      } else {
        await submitRegistrationReview({
          registrationId: rejectTarget.id,
          approve: false,
          note: cleanReason,
        });
      }
      closeRejectDialog();
      setNotice(
        tr(
          'Đã từ chối hồ sơ. VĐV có thể xem lý do trên trang đăng ký.',
          'Entry rejected. The player can see the reason on the registration page.'
        )
      );
      await load({ silent: true });
    } catch (err) {
      const msg = mapReconciliationError(err, en);
      setRejectValidation(msg);
      setErrorAlert(msg);
    } finally {
      setBusyId('');
    }
  }

  async function copyPaymentRef(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedRef(value);
    } catch {
      setErrorAlert(
        tr(
          'Không sao chép tự động được. Hãy bôi đen mã đối soát để sao chép thủ công.',
          'Could not copy automatically. Select the transfer code manually.'
        )
      );
    }
  }

  function exportCsv() {
    const quote = (val: string | number | null | undefined) =>
      `"${String(val ?? '').replaceAll('"', '""')}"`;

    const header = [
      'Nội dung',
      'VĐV / Đội',
      'VĐV đại diện',
      'Đồng đội',
      'Số điện thoại',
      'CLB',
      'Lệ phí',
      'Trạng thái đăng ký',
      'Trạng thái thanh toán',
      'Mã đối soát',
      'Số biên lai',
      'Ghi chú đối soát',
      'Thời điểm đăng ký',
    ]
      .map(quote)
      .join(',');

    const body = filtered.map((row) =>
      [
        row.event?.name,
        row.team_name,
        row.athlete?.full_name,
        row.partner?.full_name || row.partner_name,
        extractContactPhone(row),
        row.club || tr('Tự do', 'Independent'),
        row.payment_amount,
        row.status,
        getPaymentReviewState(row),
        row.payment_ref,
        row.proofs.length,
        row.admin_notes,
        row.registered_at,
      ]
        .map(quote)
        .join(',')
    );

    const csv = [header, ...body].join('\r\n');
    const anchor = document.createElement('a');
    anchor.href = URL.createObjectURL(
      new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' })
    );
    anchor.download = `dang-ky-${slug || 'giai-dau'}.csv`;
    anchor.click();
    URL.revokeObjectURL(anchor.href);
  }

  const backHref = preview
    ? `/preview/${encodeURIComponent(slug || '')}`
    : `/tournaments/${encodeURIComponent(slug || '')}`;

  const registrationStatusLabel = (status: RegistrationRow['status']) => {
    switch (status) {
      case 'approved':
        return tr('Đã duyệt', 'Approved');
      case 'rejected':
        return tr('Từ chối', 'Rejected');
      case 'waitlisted':
        return tr('Danh sách chờ', 'Waitlisted');
      case 'withdrawn':
        return tr('Đã rút', 'Withdrawn');
      default:
        return tr('Chờ duyệt', 'Pending');
    }
  };

  const paymentStateLabel = (row: RegistrationRow) => {
    const state = getPaymentReviewState(row);
    switch (state) {
      case 'paid':
        return tr('Đã thanh toán', 'Paid');
      case 'waived':
        return tr('Miễn phí', 'Waived');
      case 'refunded':
        return tr('Đã hoàn tiền', 'Refunded');
      case 'pending_review':
        return tr('Chờ đối soát', 'Pending review');
      case 'rejected':
        return tr('Đã từ chối', 'Rejected');
      default:
        return tr('Chưa thanh toán', 'Unpaid');
    }
  };

  const quickRejectReasons = [
    tr(
      'Ảnh biên lai chưa rõ số tiền hoặc mã đối soát.',
      'Receipt image is blurry or missing transfer reference.'
    ),
    tr(
      'Số tiền chuyển khoản chưa khớp lệ phí nội dung.',
      'Transfer amount does not match the event fee.'
    ),
    tr(
      'Chưa ghi nhận tiền về tài khoản ban tổ chức.',
      'Transfer has not arrived in organizer bank account.'
    ),
  ];

  const activeProof =
    receiptDialog?.row.proofs[receiptDialog.proofIndex] ?? receiptDialog?.row.proofs[0] ?? null;

  return (
    <PublicLayout onLive={() => router.push('/scoreboard')}>
      <main className={s.page}>
        <div className={base.wrap}>
          <div className={s.top}>
            <Link href={backHref} className={s.backLink}>
              <ArrowLeft />
              {tr('Chi tiết giải', 'Tournament details')}
            </Link>
            <div className={s.topActions}>
              {preview && (
                <Link className={s.navChip} href={'/preview/' + slug + '/draw'}>
                  {tr('Bốc thăm', 'Draw')}
                </Link>
              )}
              {!preview && accessState === 'ready' && (
                <>
                  <Link href="/admin/tournaments" className={s.navChip}>
                    {tr('Quản lý giải', 'Tournaments')}
                  </Link>
                  <Link
                    href={`/admin/tournaments/${encodeURIComponent(slug || '')}/draw`}
                    className={s.navChip}
                  >
                    {tr('Bốc thăm', 'Draw')}
                  </Link>
                </>
              )}
              {accessState === 'ready' && tournament && (
                <>
                  {events.length > 0 && (
                    <button
                      type="button"
                      className={s.addPrimaryBtn}
                      aria-expanded={manualOpen}
                      onClick={() => {
                        setManualOpen((prev) => !prev);
                        setManualError('');
                      }}
                    >
                      <UserPlus />
                      {tr('Thêm VĐV / Đội', 'Add player / team')}
                    </button>
                  )}
                  <button type="button" className={s.exportBtn} onClick={exportCsv}>
                    <Download />
                    {tr('Tải CSV', 'Export CSV')}
                  </button>
                </>
              )}
            </div>
          </div>

          <section className={s.heroCard}>
            <div className={s.heroMain}>
              <h1>{tr('Đăng ký & đối soát thanh toán', 'Registrations & payment review')}</h1>
              {tournament && (
                <>
                  <p className={s.tourTitle}>{tournament.name}</p>
                  <div className={s.heroMeta}>
                    <span>
                      <CalendarDays />
                      {dates({
                        startDate: tournament.start_date,
                        endDate: tournament.end_date,
                      } as Parameters<typeof dates>[0])}
                    </span>
                    {tournament.venue && (
                      <span>
                        <MapPin />
                        {tournament.venue}
                      </span>
                    )}
                  </div>
                </>
              )}
            </div>
            {accessState === 'ready' && (
              <div className={s.roleBadge} data-preview={preview ? 'true' : undefined}>
                <ShieldCheck />
                {preview
                  ? tr('Bản xem trước · Không lưu dữ liệu thật', 'Preview · No real transactions')
                  : viewerRole === 'admin'
                    ? tr('Quản trị viên hệ thống', 'Platform admin')
                    : tr('Chủ giải đã xác thực', 'Verified organizer')}
              </div>
            )}
          </section>

          {notice && (
            <div className={s.notice} role="status">
              <CheckCircle2 />
              <span>{notice}</span>
              <button
                type="button"
                aria-label={tr('Đóng thông báo', 'Dismiss notice')}
                onClick={() => setNotice('')}
              >
                <X />
              </button>
            </div>
          )}

          {errorAlert && (
            <div className={s.errorBanner} role="alert">
              <AlertCircle />
              <span>{errorAlert}</span>
              <button
                type="button"
                aria-label={tr('Đóng cảnh báo', 'Dismiss alert')}
                onClick={() => setErrorAlert('')}
              >
                <X />
              </button>
            </div>
          )}

          {accessState === 'loading' ? (
            <div className={s.stateCard} role="status">
              <LoaderCircle className={s.spin} />
              <div>
                <h2>{tr('Đang tải dữ liệu đối soát…', 'Loading reconciliation data…')}</h2>
                <p>
                  {tr(
                    'Hệ thống đang kiểm tra quyền truy cập và đồng bộ danh sách đăng ký.',
                    'Verifying access permissions and loading registrations.'
                  )}
                </p>
              </div>
            </div>
          ) : accessState === 'offline' ? (
            <div className={s.stateCard}>
              <ShieldAlert />
              <div>
                <h2>{tr('Chưa kết nối Supabase', 'Supabase is not configured')}</h2>
                <p>
                  {tr(
                    'Chế độ cục bộ không hỗ trợ đối soát thanh toán trực tuyến và lưu trữ biên lai.',
                    'Local mode does not have an active online payment reconciliation backend.'
                  )}
                </p>
              </div>
              <Link href="/admin/tournaments" className={base.primary}>
                {tr('Về trang quản lý giải', 'Back to dashboard')}
              </Link>
            </div>
          ) : accessState === 'unauthenticated' ? (
            <div className={s.stateCard}>
              <ShieldAlert />
              <div>
                <h2>{tr('Cần đăng nhập ban tổ chức', 'Organizer sign-in required')}</h2>
                <p>
                  {tr(
                    'Vui lòng đăng nhập bằng tài khoản chủ giải hoặc quản trị viên để xem hồ sơ và biên lai.',
                    'Sign in with the tournament organizer or admin account to view entries and receipts.'
                  )}
                </p>
              </div>
              <Link
                href={`/login?redirect=${encodeURIComponent(`/admin/tournaments/${slug || ''}/registrations`)}`}
                className={base.primary}
              >
                {tr('Đăng nhập', 'Sign in')}
              </Link>
            </div>
          ) : accessState === 'not_found' ? (
            <div className={s.stateCard}>
              <AlertCircle />
              <div>
                <h2>{tr('Không tìm thấy giải đấu', 'Tournament not found')}</h2>
                <p>
                  {tr(
                    'Đường dẫn giải đấu không tồn tại hoặc đã bị xóa.',
                    'This tournament URL does not exist or is unavailable.'
                  )}
                </p>
              </div>
              <Link href="/admin/tournaments" className={base.primary}>
                {tr('Danh sách giải quản lý', 'Managed tournaments')}
              </Link>
            </div>
          ) : accessState === 'forbidden' ? (
            <div className={s.stateCard} role="alert">
              <ShieldAlert />
              <div>
                <h2>{tr('Bạn không có quyền quản lý giải này', 'Access denied')}</h2>
                <p>
                  {tr(
                    'Chỉ chủ giải (đối chiếu qua tài khoản ban tổ chức) hoặc quản trị viên mới được xem hồ sơ VĐV và biên lai.',
                    'Only the owning tournament organizer or a platform admin can access registrations and private receipts.'
                  )}
                </p>
              </div>
              <Link href={backHref} className={base.outline}>
                {tr('Quay lại chi tiết giải', 'Back to tournament')}
              </Link>
            </div>
          ) : (
            <>
              {hasDoublesEvents && (
                <div
                  className={s.workspaceTabs}
                  role="tablist"
                  aria-label={tr('Phân hệ quản lý đăng ký', 'Registration management tabs')}
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={workspaceTab === 'registrations'}
                    className={s.workspaceTab}
                    onClick={() => setWorkspaceTab('registrations')}
                  >
                    <FileCheck2 size={16} />
                    <span>{tr('Hồ sơ & Đối soát', 'Registrations & Payments')}</span>
                    <b>{effectiveRows.length}</b>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={workspaceTab === 'pairing'}
                    className={s.workspaceTab}
                    onClick={() => setWorkspaceTab('pairing')}
                  >
                    <Shuffle size={16} />
                    <span>{tr('Chia trình & Ghép cặp', 'Tiered Pairing Draw')}</span>
                    {tieredEventsCount > 0 && <b>{tieredEventsCount}</b>}
                  </button>
                </div>
              )}

              {manualOpen && selectedManualEvent && (
                <section
                  className={s.manualSection}
                  aria-label={tr('Thêm VĐV hoặc cặp đấu thủ công', 'Add player or team manually')}
                >
                  <div className={s.manualHeader}>
                    <div>
                      <h2>
                        <UserPlus />
                        <span>
                          {tr('Thêm VĐV / Cặp đấu thủ công', 'Add Players or Pairs Manually')}
                        </span>
                      </h2>
                      <p>
                        {tr(
                          'Nhập trực tiếp VĐV đăng ký qua Zalo, tiền mặt hoặc danh sách Excel từ CLB mà không cần tải biên lai.',
                          'Add walk-in players, guests, or pasted Excel/Zalo rosters directly without receipt uploads.'
                        )}
                      </p>
                    </div>
                    <button
                      type="button"
                      className={s.manualClose}
                      aria-label={tr('Đóng khung thêm VĐV', 'Close manual entry panel')}
                      onClick={() => setManualOpen(false)}
                    >
                      <X />
                    </button>
                  </div>

                  <div className={s.manualTabs} role="tablist">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={manualMode === 'single'}
                      className={s.manualTab}
                      onClick={() => {
                        setManualMode('single');
                        setManualError('');
                      }}
                    >
                      <UserPlus size={16} />
                      <span>{tr('Thêm từng VĐV / Đội', 'Single entry')}</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={manualMode === 'bulk'}
                      className={s.manualTab}
                      onClick={() => {
                        setManualMode('bulk');
                        setManualError('');
                      }}
                    >
                      <ClipboardList size={16} />
                      <span>{tr('Dán danh sách (Excel / Zalo)', 'Bulk paste (Excel / Zalo)')}</span>
                    </button>
                  </div>

                  {manualError && (
                    <div className={s.errorBanner} role="alert">
                      <AlertCircle />
                      <span>{manualError}</span>
                    </div>
                  )}

                  {manualMode === 'single' ? (
                    <form onSubmit={handleManualSingleSubmit} className={s.manualForm}>
                      <div className={s.manualGrid2}>
                        <div className={s.manualField}>
                          <label htmlFor="manual-event-single">
                            {tr('Nội dung thi đấu', 'Event')} <span className={s.manualReq}>*</span>
                          </label>
                          <select
                            id="manual-event-single"
                            value={selectedManualEvent.id}
                            onChange={(e) => {
                              setManualEventId(e.target.value);
                              setManualTier('');
                              setManualError('');
                            }}
                            className={s.manualSelect}
                          >
                            {effectiveEvents.map((ev) => (
                              <option key={ev.id} value={ev.id}>
                                {ev.name}
                                {isTieredPairingEvent(ev)
                                  ? tr(' · Chia trình ghép cặp', ' · Tiered draw')
                                  : ''}{' '}
                                (
                                {ev.registration_fee > 0
                                  ? formatCurrency(ev.registration_fee)
                                  : tr('Miễn phí', 'Free')}
                                )
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className={s.manualField}>
                          <label htmlFor="manual-settlement-single">
                            {tr('Trạng thái duyệt & lệ phí', 'Approval & payment status')}
                          </label>
                          <select
                            id="manual-settlement-single"
                            value={manualSettlement}
                            onChange={(e) =>
                              setManualSettlement(e.target.value as ManualSettlement)
                            }
                            className={s.manualSelect}
                          >
                            <option value="paid">
                              {tr(
                                'Đã thu lệ phí (tiền mặt / CK) — Duyệt ngay vào bốc thăm',
                                'Fee collected — Approve directly to draw'
                              )}
                            </option>
                            <option value="waived">
                              {tr(
                                'Miễn lệ phí / Khách mời — Duyệt ngay vào bốc thăm',
                                'Fee waived / Guest — Approve directly to draw'
                              )}
                            </option>
                            <option value="pending">
                              {tr(
                                'Chờ thu lệ phí — Ghi nhận hồ sơ chờ xác nhận sau',
                                'Pending payment — Confirm fee later'
                              )}
                            </option>
                          </select>
                        </div>
                      </div>

                      <div
                        className={
                          manualNeedsPartner || manualEventTiered ? s.manualGrid3 : s.manualGrid2
                        }
                      >
                        <div className={s.manualField}>
                          <label htmlFor="manual-athlete">
                            {manualNeedsPartner
                              ? tr('Họ tên VĐV 1', 'Player 1 name')
                              : tr('Họ tên VĐV', 'Player name')}{' '}
                            <span className={s.manualReq}>*</span>
                          </label>
                          <input
                            id="manual-athlete"
                            type="text"
                            required
                            value={manualAthlete}
                            onChange={(e) => setManualAthlete(e.target.value)}
                            placeholder={tr('VD: Nguyễn Minh', 'e.g. Minh Nguyen')}
                            className={s.manualInput}
                          />
                        </div>

                        {manualNeedsPartner && (
                          <div className={s.manualField}>
                            <label htmlFor="manual-partner">
                              {tr('Họ tên VĐV 2 (Đồng đội)', 'Player 2 (Partner)')}{' '}
                              <span className={s.manualReq}>*</span>
                            </label>
                            <input
                              id="manual-partner"
                              type="text"
                              required
                              value={manualPartner}
                              onChange={(e) => setManualPartner(e.target.value)}
                              placeholder={tr('VD: Trần Hoàng', 'e.g. Hoang Tran')}
                              className={s.manualInput}
                            />
                          </div>
                        )}

                        {manualEventTiered && (
                          <div className={s.manualField}>
                            <label htmlFor="manual-tier-single">
                              {tr('Hạng trình / Giỏ (tùy chọn)', 'Skill tier pot (optional)')}
                            </label>
                            <select
                              id="manual-tier-single"
                              value={manualTier}
                              onChange={(e) => setManualTier(e.target.value)}
                              className={s.manualSelect}
                            >
                              <option value="">{tr('Chưa gán — xếp sau', 'Unassigned')}</option>
                              {manualPresetConfig.tiers.map((tier) => (
                                <option key={tier} value={tier}>
                                  {en
                                    ? manualPresetConfig.labelsEn[tier] || tier
                                    : manualPresetConfig.labelsVi[tier] || tier}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}

                        <div className={s.manualField}>
                          <label htmlFor="manual-club">
                            {tr('Câu lạc bộ / Đơn vị', 'Club / Team')}
                          </label>
                          <input
                            id="manual-club"
                            type="text"
                            value={manualClub}
                            onChange={(e) => setManualClub(e.target.value)}
                            placeholder={tr('VD: CLB Cầu Giấy', 'e.g. Cau Giay Club')}
                            className={s.manualInput}
                          />
                        </div>
                      </div>

                      <div className={s.manualGrid2}>
                        <div className={s.manualField}>
                          <label htmlFor="manual-phone">
                            {tr('Số điện thoại liên hệ', 'Contact phone')}
                          </label>
                          <input
                            id="manual-phone"
                            type="tel"
                            value={manualPhone}
                            onChange={(e) => setManualPhone(e.target.value)}
                            placeholder="0901234567"
                            className={s.manualInput}
                          />
                        </div>

                        <div className={s.manualField}>
                          <label htmlFor="manual-note-single">
                            {tr('Ghi chú BTC (tùy chọn)', 'Organizer note (optional)')}
                          </label>
                          <input
                            id="manual-note-single"
                            type="text"
                            value={manualNote}
                            onChange={(e) => setManualNote(e.target.value)}
                            placeholder={tr(
                              'VD: Đã nộp tiền mặt tại sân',
                              'e.g. Paid cash at court desk'
                            )}
                            className={s.manualInput}
                          />
                        </div>
                      </div>

                      <div className={s.manualFooter}>
                        <span className={s.manualHint}>
                          {manualSettlement === 'pending'
                            ? tr(
                                'Đội mới ở trạng thái Chờ duyệt và chưa đưa vào danh sách bốc thăm tới khi bạn xác nhận thu phí.',
                                'Entry stays pending until fee is confirmed.'
                              )
                            : tr(
                                'Đội sẽ được duyệt ngay và tự động xuất hiện ở trang Bốc thăm & Trang khách.',
                                'Entry is approved immediately for draw & public roster.'
                              )}
                        </span>
                        <button type="submit" disabled={manualBusy} className={s.addPrimaryBtn}>
                          {manualBusy ? <LoaderCircle className={s.spin} /> : <CheckCircle2 />}
                          <span>
                            {manualSettlement === 'pending'
                              ? tr('Lưu hồ sơ chờ thu phí', 'Save pending entry')
                              : tr('Thêm & Duyệt vào giải', 'Add & Approve entry')}
                          </span>
                        </button>
                      </div>
                    </form>
                  ) : (
                    <form onSubmit={handleManualBulkSubmit} className={s.manualForm}>
                      <div className={s.manualGrid3}>
                        <div className={s.manualField}>
                          <label htmlFor="manual-event-bulk">
                            {tr('Nội dung thi đấu', 'Event')} <span className={s.manualReq}>*</span>
                          </label>
                          <select
                            id="manual-event-bulk"
                            value={selectedManualEvent.id}
                            onChange={(e) => {
                              setManualEventId(e.target.value);
                              setManualTier('');
                              setManualError('');
                            }}
                            className={s.manualSelect}
                          >
                            {effectiveEvents.map((ev) => (
                              <option key={ev.id} value={ev.id}>
                                {ev.name}
                                {isTieredPairingEvent(ev)
                                  ? tr(' · Chia trình ghép cặp', ' · Tiered draw')
                                  : ''}{' '}
                                (
                                {ev.registration_fee > 0
                                  ? formatCurrency(ev.registration_fee)
                                  : tr('Miễn phí', 'Free')}
                                )
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className={s.manualField}>
                          <label htmlFor="manual-settlement-bulk">
                            {tr('Trạng thái duyệt & lệ phí', 'Approval & payment status')}
                          </label>
                          <select
                            id="manual-settlement-bulk"
                            value={manualSettlement}
                            onChange={(e) =>
                              setManualSettlement(e.target.value as ManualSettlement)
                            }
                            className={s.manualSelect}
                          >
                            <option value="paid">
                              {tr('Đã thu lệ phí — Duyệt ngay', 'Fee collected — Approve')}
                            </option>
                            <option value="waived">
                              {tr('Miễn lệ phí / Nội bộ — Duyệt ngay', 'Fee waived — Approve')}
                            </option>
                            <option value="pending">
                              {tr('Chờ thu lệ phí — Duyệt sau', 'Pending payment')}
                            </option>
                          </select>
                        </div>

                        <div className={s.manualField}>
                          <label htmlFor="manual-default-club">
                            {tr('CLB mặc định (nếu dòng không ghi)', 'Default club (optional)')}
                          </label>
                          <input
                            id="manual-default-club"
                            type="text"
                            value={manualDefaultClub}
                            onChange={(e) => setManualDefaultClub(e.target.value)}
                            placeholder={tr('VD: CLB Cầu Giấy', 'e.g. Cau Giay Club')}
                            className={s.manualInput}
                          />
                        </div>
                      </div>

                      <div className={s.manualField}>
                        <label htmlFor="manual-bulk-text">
                          {tr(
                            'Dán danh sách VĐV / cặp đấu (mỗi dòng 1 đội)',
                            'Paste player / pair list (one per line)'
                          )}{' '}
                          <span className={s.manualReq}>*</span>
                        </label>
                        <textarea
                          id="manual-bulk-text"
                          rows={6}
                          value={manualBulkText}
                          onChange={(e) => {
                            setManualBulkText(e.target.value);
                            if (manualError) setManualError('');
                          }}
                          placeholder={
                            manualNeedsPartner
                              ? tr(
                                  'Hỗ trợ copy từ Excel hoặc tin nhắn Zalo, ví dụ:\n1. Nguyễn Minh / Trần Hoàng - CLB Sao Mai - 0901234567\n2. Lê Sơn + Gia Bảo (CLB Đống Đa)\nHoặc copy cột Excel: Tên VĐV 1 [Tab] Tên VĐV 2 [Tab] CLB [Tab] SĐT',
                                  'Paste from Excel or chat, e.g.:\n1. Minh Nguyen / Hoang Tran - Sao Mai Club - 0901234567\nPlayer 1 [Tab] Player 2 [Tab] Club [Tab] Phone'
                                )
                              : manualEventTiered
                                ? tr(
                                    'Dán từng VĐV cá nhân kèm hạng trình (từ Excel hoặc Zalo):\n1. Nguyễn Văn Hùng | A | CLB VT | 0901234567\n2. Trần Minh Tuấn | D | CLB VT\nHoặc copy cột Excel: Họ tên [Tab] Hạng (A/B/C/D) [Tab] CLB [Tab] SĐT',
                                    'Paste individual players with optional tiers:\n1. Minh Nguyen | A | Sao Mai Club | 0901234567\nPlayer [Tab] Tier (A/B/C/D) [Tab] Club [Tab] Phone'
                                  )
                                : tr(
                                    'Hỗ trợ copy từ Excel hoặc tin nhắn Zalo, ví dụ:\n1. Đặng Linh Chi - CLB Hoàn Kiếm - 0933445566\nNguyễn Hải Yến [Tab] CLB Thanh Xuân [Tab] 0911223344',
                                    'Paste from Excel or chat, e.g.:\n1. Linh Chi Dang - Hoan Kiem Club - 0933445566\nPlayer Name [Tab] Club [Tab] Phone'
                                  )
                          }
                          className={s.manualTextarea}
                        />
                        <span className={s.manualHint}>
                          {manualNeedsPartner
                            ? tr(
                                'Định dạng đôi cố định: ngăn cách 2 VĐV bằng dấu "/" hoặc "+" hoặc cột Tab từ Excel; tách CLB/SĐT bằng dấu "-" hoặc Tab.',
                                'Doubles format: separate partners with "/" or "+" or Tab columns from Excel.'
                              )
                            : manualEventTiered
                              ? tr(
                                  'Định dạng chia trình: mỗi dòng 1 VĐV, ngăn cách bằng "|" hoặc Tab kèm cột hạng trình (A/B/C/D hoặc Nam A/Nữ B).',
                                  'Tiered format: one player per line with optional tier token (A/B/C/D or MA/FB).'
                                )
                              : tr(
                                  'Định dạng đơn: mỗi dòng 1 tên VĐV, có thể kèm "- CLB - SĐT" hoặc copy từ các cột Excel.',
                                  'Singles format: one player per line, optionally followed by "- Club - Phone" or Tab columns.'
                                )}
                        </span>
                      </div>

                      {parsedBulkRows.length > 0 && (
                        <div className={s.previewBox}>
                          <div className={s.previewHead}>
                            <span>
                              {tr('Xem trước danh sách nhận diện', 'Parsed list preview')}
                            </span>
                            <div className={s.previewStats}>
                              <span className={s.previewOk}>
                                {validBulkRows.length} {tr('hợp lệ', 'valid')}
                              </span>
                              {invalidBulkCount > 0 && (
                                <span className={s.previewErr}>
                                  {invalidBulkCount} {tr('dòng lỗi', 'invalid')}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className={s.previewTableWrap}>
                            <table className={s.previewTable}>
                              <thead>
                                <tr>
                                  <th>#</th>
                                  <th>
                                    {manualNeedsPartner
                                      ? tr('Cặp VĐV', 'Pair')
                                      : tr('VĐV', 'Player')}
                                  </th>
                                  {manualEventTiered && <th>{tr('Hạng trình', 'Tier')}</th>}
                                  <th>{tr('CLB', 'Club')}</th>
                                  <th>{tr('SĐT', 'Phone')}</th>
                                  <th>{tr('Kiểm tra', 'Check')}</th>
                                </tr>
                              </thead>
                              <tbody>
                                {parsedBulkRows.map((item) => (
                                  <tr key={`${item.lineNumber}-${item.raw}`}>
                                    <td>{item.lineNumber}</td>
                                    <td>
                                      <strong>{item.athleteName || '—'}</strong>
                                      {manualNeedsPartner && (
                                        <>
                                          {' / '}
                                          <strong>{item.partnerName || '—'}</strong>
                                        </>
                                      )}
                                    </td>
                                    {manualEventTiered && (
                                      <td>
                                        <span className={s.manualTag}>
                                          {item.pairingTier || tr('Chưa gán', 'Unassigned')}
                                        </span>
                                      </td>
                                    )}
                                    <td>{item.club || tr('Tự do', 'Independent')}</td>
                                    <td>{item.phone || '—'}</td>
                                    <td>
                                      {item.error === 'MISSING_PARTNER' ? (
                                        <span className={s.previewErr}>
                                          {tr('Thiếu tên bạn đôi', 'Missing partner')}
                                        </span>
                                      ) : item.error === 'SAME_PARTNER' ? (
                                        <span className={s.previewErr}>
                                          {tr('Trùng tên bạn đôi', 'Duplicate partner')}
                                        </span>
                                      ) : item.error === 'MISSING_NAME' ? (
                                        <span className={s.previewErr}>
                                          {tr('Thiếu tên VĐV', 'Missing name')}
                                        </span>
                                      ) : (
                                        <span className={s.previewOk}>{tr('Hợp lệ', 'Ready')}</span>
                                      )}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}

                      <div className={s.manualFooter}>
                        <div className={s.manualField} style={{ minWidth: 'min(100%, 280px)' }}>
                          <label htmlFor="manual-note-bulk">
                            {tr('Ghi chú đợt nhập (tùy chọn)', 'Batch note (optional)')}
                          </label>
                          <input
                            id="manual-note-bulk"
                            type="text"
                            value={manualNote}
                            onChange={(e) => setManualNote(e.target.value)}
                            placeholder={tr(
                              'VD: Danh sách CLB gửi qua Zalo',
                              'e.g. Club roster import'
                            )}
                            className={s.manualInput}
                          />
                        </div>

                        <button
                          type="submit"
                          disabled={
                            manualBusy || validBulkRows.length === 0 || invalidBulkCount > 0
                          }
                          className={s.addPrimaryBtn}
                        >
                          {manualBusy ? <LoaderCircle className={s.spin} /> : <CheckCircle2 />}
                          <span>
                            {manualEventTiered
                              ? tr(
                                  `Nhập ${validBulkRows.length} VĐV vào giải`,
                                  `Import ${validBulkRows.length} players`
                                )
                              : tr(
                                  `Nhập ${validBulkRows.length} đội vào giải`,
                                  `Import ${validBulkRows.length} entries`
                                )}
                          </span>
                        </button>
                      </div>
                    </form>
                  )}
                </section>
              )}

              {workspaceTab === 'pairing' && hasDoublesEvents ? (
                <TieredPairingPanel
                  slug={slug || ''}
                  events={effectiveEvents}
                  rows={effectiveRows}
                  initialEventId={requestedEventId}
                  en={en}
                  preview={preview}
                  mutationRevision={mutationRevision}
                  onReload={() => load({ silent: true })}
                  onEventConfigSaved={(evId, stageConfigs) => {
                    setEvents((prev) =>
                      prev.map((ev) =>
                        ev.id === evId ? { ...ev, stage_configs: stageConfigs } : ev
                      )
                    );
                  }}
                  onPreviewConfigChange={(evId, cfg) => {
                    setPreviewEventOverrides((prev) => {
                      const next = { ...prev, [evId]: cfg };
                      if (typeof window !== 'undefined' && slug) {
                        localStorage.setItem('vt-preview-events:v1:' + slug, JSON.stringify(next));
                      }
                      return next;
                    });
                  }}
                  onTierUpdate={(assignments) => {
                    const map = new Map(
                      assignments.map((a) => [a.registration_id, a.pairing_tier])
                    );
                    setRows((prev) =>
                      prev.map((row) =>
                        map.has(row.id) ? { ...row, pairing_tier: map.get(row.id) ?? null } : row
                      )
                    );
                  }}
                  onPreviewCommitPairs={(evId, committedEntries) => {
                    if (typeof window !== 'undefined' && slug) {
                      try {
                        const existing =
                          (JSON.parse(
                            localStorage.getItem('vt-preview-entries:v1:' + slug) || 'null'
                          ) as Record<string, CommittedPairItem[]> | null) ?? {};
                        existing[evId] = committedEntries;
                        localStorage.setItem(
                          'vt-preview-entries:v1:' + slug,
                          JSON.stringify(existing)
                        );
                      } catch {
                        // ignore local preview write failure
                      }
                    }
                  }}
                  onOpenManualAdd={(evId) => {
                    setManualEventId(evId);
                    setManualOpen(true);
                    setManualError('');
                  }}
                  onEditRegistration={(registrationId) => {
                    const found = effectiveRows.find((r) => r.id === registrationId);
                    if (found) startEdit(found);
                  }}
                  onDeleteRegistration={(registrationId) => {
                    const found = effectiveRows.find((r) => r.id === registrationId);
                    if (found) startDelete(found);
                  }}
                  onNotice={setNotice}
                  onError={setErrorAlert}
                />
              ) : (
                <>
                  <section
                    className={s.stats}
                    aria-label={tr('Thống kê đăng ký', 'Registration stats')}
                  >
                    <div className={s.statCard}>
                      <span className={s.statIcon}>
                        <UsersRound />
                      </span>
                      <div>
                        <span className={s.statLabel}>{tr('Số lượng hồ sơ', 'Total entries')}</span>
                        <strong className={s.statValue}>{stats.totalEntries}</strong>
                        <small className={s.statSub}>
                          {stats.approvedEntries} {tr('đã duyệt chính thức', 'officially approved')}
                        </small>
                      </div>
                    </div>

                    <div
                      className={s.statCard}
                      data-highlight={stats.pendingReceipts > 0 ? 'true' : undefined}
                    >
                      <span className={s.statIcon}>
                        <Clock3 />
                      </span>
                      <div>
                        <span className={s.statLabel}>
                          {tr('Biên lai cần đối soát', 'Pending receipts')}
                        </span>
                        <strong className={s.statValue}>{stats.pendingReceipts}</strong>
                        <small className={s.statSub}>
                          {stats.pendingReceipts > 0
                            ? tr('Đang chờ ban tổ chức xác nhận', 'Awaiting organizer confirmation')
                            : tr('Không có biên lai tồn đọng', 'All submitted receipts reviewed')}
                        </small>
                      </div>
                    </div>

                    <div className={s.statCard}>
                      <span className={s.statIcon}>
                        <FileCheck2 />
                      </span>
                      <div>
                        <span className={s.statLabel}>
                          {tr('Tổng tiền chờ xác nhận', 'Amount pending review')}
                        </span>
                        <strong className={s.statValue}>
                          {formatCurrency(stats.pendingAmount)}
                        </strong>
                        <small className={s.statSub}>
                          {tr('Đã xác nhận:', 'Confirmed:')} {formatCurrency(stats.confirmedAmount)}
                        </small>
                      </div>
                    </div>
                  </section>

                  <section className={s.toolbarSection}>
                    <div className={s.controls}>
                      <label className={s.searchBox}>
                        <Search />
                        <input
                          type="search"
                          aria-label={tr('Tìm hồ sơ đăng ký', 'Search registrations')}
                          placeholder={tr(
                            'Tìm tên VĐV, đồng đội, SĐT, CLB hoặc mã đối soát',
                            'Search player, partner, phone, club or transfer code'
                          )}
                          value={query}
                          onChange={(e) => setQuery(e.target.value)}
                        />
                      </label>
                      <select
                        className={s.eventSelect}
                        aria-label={tr('Lọc theo nội dung', 'Filter by event')}
                        value={eventFilter}
                        onChange={(e) => setEventFilter(e.target.value)}
                      >
                        <option value="all">{tr('Tất cả nội dung', 'All events')}</option>
                        {effectiveEvents.map((ev) => (
                          <option key={ev.id} value={ev.id}>
                            {ev.name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className={s.refreshBtn}
                        onClick={() => void load({ silent: true })}
                        disabled={Boolean(busyId)}
                      >
                        <RefreshCw />
                        <span>{tr('Làm mới', 'Refresh')}</span>
                      </button>
                    </div>

                    <div
                      className={s.filterTabs}
                      role="group"
                      aria-label={tr('Lọc trạng thái', 'Status filters')}
                    >
                      {(
                        [
                          ['all', tr('Tất cả', 'All'), filterCounts.all],
                          [
                            'pending_review',
                            tr('Cần đối soát', 'Needs review'),
                            filterCounts.pending_review,
                          ],
                          ['paid', tr('Đã thanh toán', 'Paid'), filterCounts.paid],
                          ['waived', tr('Miễn phí', 'Free'), filterCounts.waived],
                          [
                            'awaiting_receipt',
                            tr('Chưa gửi biên lai', 'No receipt'),
                            filterCounts.awaiting_receipt,
                          ],
                          ['rejected', tr('Đã từ chối', 'Rejected'), filterCounts.rejected],
                        ] as const
                      ).map(([key, label, count]) => (
                        <button
                          key={key}
                          type="button"
                          className={s.filterTab}
                          aria-pressed={reviewFilter === key}
                          onClick={() => setReviewFilter(key)}
                        >
                          <span>{label}</span>
                          <b>{count}</b>
                        </button>
                      ))}
                    </div>
                  </section>

                  {!filtered.length ? (
                    <div className={s.emptyState}>
                      <UsersRound />
                      <p>
                        {query || eventFilter !== 'all' || reviewFilter !== 'all'
                          ? tr(
                              'Không tìm thấy hồ sơ nào khớp với bộ lọc hiện tại.',
                              'No registrations match the current filters.'
                            )
                          : tr(
                              'Giải đấu chưa ghi nhận hồ sơ đăng ký nào.',
                              'No registrations have been submitted for this tournament yet.'
                            )}
                      </p>
                      {query || eventFilter !== 'all' || reviewFilter !== 'all' ? (
                        <button
                          type="button"
                          className={base.outline}
                          onClick={() => {
                            setQuery('');
                            setEventFilter('all');
                            setReviewFilter('all');
                          }}
                        >
                          {tr('Xóa bộ lọc', 'Clear filters')}
                        </button>
                      ) : (
                        events.length > 0 &&
                        !manualOpen && (
                          <button
                            type="button"
                            className={s.addPrimaryBtn}
                            onClick={() => {
                              setManualOpen(true);
                              setManualError('');
                            }}
                          >
                            <UserPlus />
                            {tr('Thêm VĐV / Đội thủ công', 'Add player / pair manually')}
                          </button>
                        )
                      )}
                    </div>
                  ) : (
                    <div className={s.tableWrap}>
                      <table className={s.table}>
                        <thead>
                          <tr>
                            <th>{tr('VĐV / Đội', 'Player / Team')}</th>
                            <th>{tr('Nội dung', 'Event')}</th>
                            <th>{tr('Lệ phí', 'Fee')}</th>
                            <th>{tr('Mã đối soát', 'Transfer code')}</th>
                            <th>{tr('Trạng thái ĐK', 'Registration')}</th>
                            <th>{tr('Thanh toán', 'Payment')}</th>
                            <th>{tr('Biên lai', 'Receipt')}</th>
                            <th>{tr('Đăng ký lúc', 'Registered at')}</th>
                            <th>
                              <span className="sr-only">{tr('Thao tác', 'Actions')}</span>
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {filtered.map((row) => {
                            const phone = extractContactPhone(row);
                            const manualEntry = isManualRegistration(row);
                            const manualPending = isManualPendingUnpaid(row);
                            const pendingReceipt = !manualPending && reviewable(row);
                            const reviewState = getPaymentReviewState(row);
                            const isDoubles = ['md', 'wd', 'xd'].includes(
                              row.event?.event_type || ''
                            );
                            const latestProof = row.proofs[0] ?? null;
                            const isRowBusy = busyId === row.id;
                            const eventFee = Number(
                              row.event?.registration_fee ?? row.payment_amount ?? 0
                            );

                            return (
                              <tr
                                key={row.id}
                                data-pending={pendingReceipt || manualPending ? 'true' : undefined}
                              >
                                <td data-label={tr('VĐV / Đội', 'Player / Team')}>
                                  <strong className={s.teamName}>{row.team_name}</strong>
                                  <small className={s.subMeta}>
                                    {[
                                      row.athlete?.full_name &&
                                        row.athlete.full_name !== row.team_name &&
                                        row.athlete.full_name,
                                      phone,
                                      row.club || tr('Tự do', 'Independent'),
                                    ]
                                      .filter(Boolean)
                                      .join(' · ')}
                                  </small>
                                </td>

                                <td data-label={tr('Nội dung', 'Event')}>
                                  <span className={s.eventName}>{row.event?.name || '—'}</span>
                                  <small className={s.subMeta}>
                                    {isDoubles
                                      ? isTieredPairingEvent(row.event)
                                        ? row.pairing_tier
                                          ? tr(
                                              `Đôi chia trình · Giỏ ${row.pairing_tier}`,
                                              `Tiered doubles · Pot ${row.pairing_tier}`
                                            )
                                          : tr('Đôi chia trình', 'Tiered doubles')
                                        : tr('Nội dung đôi', 'Doubles')
                                      : tr('Nội dung đơn', 'Singles')}
                                  </small>
                                </td>

                                <td data-label={tr('Lệ phí', 'Fee')}>
                                  <span className={s.amount}>
                                    {row.payment_amount > 0
                                      ? formatCurrency(row.payment_amount)
                                      : tr('Miễn phí', 'Free')}
                                  </span>
                                </td>

                                <td data-label={tr('Mã đối soát', 'Transfer code')}>
                                  {row.payment_ref ? (
                                    <div className={s.refCell}>
                                      <code>{row.payment_ref}</code>
                                      <button
                                        type="button"
                                        className={s.copyBtn}
                                        aria-label={tr(
                                          'Sao chép mã đối soát',
                                          'Copy transfer code'
                                        )}
                                        onClick={() => void copyPaymentRef(row.payment_ref!)}
                                      >
                                        {copiedRef === row.payment_ref ? <Check /> : <Copy />}
                                      </button>
                                    </div>
                                  ) : (
                                    <span className={s.muted}>—</span>
                                  )}
                                </td>

                                <td data-label={tr('Trạng thái ĐK', 'Registration')}>
                                  <span className={s.regPill} data-reg={row.status}>
                                    {registrationStatusLabel(row.status)}
                                  </span>
                                  {row.status === 'rejected' && row.admin_notes && (
                                    <small className={s.rejectNote}>{row.admin_notes}</small>
                                  )}
                                </td>

                                <td data-label={tr('Thanh toán', 'Payment')}>
                                  <span className={s.payPill} data-pay={reviewState}>
                                    {paymentStateLabel(row)}
                                  </span>
                                </td>

                                <td data-label={tr('Biên lai', 'Receipt')}>
                                  {latestProof ? (
                                    <button
                                      type="button"
                                      className={s.receiptBtn}
                                      disabled={Boolean(busyId) || openingProofId === row.id}
                                      onClick={() => void openReceiptPreview(row, 0)}
                                    >
                                      {openingProofId === row.id ? (
                                        <LoaderCircle className={s.spin} />
                                      ) : (
                                        <Eye />
                                      )}
                                      <span>
                                        {latestProof.verified_at
                                          ? tr('Xem biên lai đã duyệt', 'View verified')
                                          : tr('Xem biên lai', 'View receipt')}
                                        {row.proofs.length > 1 ? ` (${row.proofs.length})` : ''}
                                      </span>
                                    </button>
                                  ) : manualEntry ? (
                                    <span className={s.manualTag}>
                                      {tr('BTC nhập tay', 'Manual entry')}
                                    </span>
                                  ) : (
                                    <span className={s.muted}>
                                      {row.payment_status === 'waived'
                                        ? '—'
                                        : tr('Chưa gửi', 'Not uploaded')}
                                    </span>
                                  )}
                                </td>

                                <td data-label={tr('Đăng ký lúc', 'Registered at')}>
                                  <span className={s.timeCell}>
                                    {formatDateTime(row.registered_at, en)}
                                  </span>
                                </td>

                                <td data-label={tr('Thao tác', 'Actions')}>
                                  <div className={s.actionCellStack}>
                                    {manualPending ? (
                                      <div className={s.actions}>
                                        <button
                                          type="button"
                                          className={s.approveBtn}
                                          disabled={Boolean(busyId)}
                                          onClick={() => void handleManualConfirm(row, false)}
                                        >
                                          {isRowBusy ? (
                                            <LoaderCircle className={s.spin} />
                                          ) : (
                                            <CheckCircle2 />
                                          )}
                                          <span>
                                            {eventFee > 0
                                              ? tr('Xác nhận đã thu', 'Confirm collected')
                                              : tr('Duyệt đăng ký', 'Approve entry')}
                                          </span>
                                        </button>
                                        {eventFee > 0 && (
                                          <button
                                            type="button"
                                            className={s.waiveBtn}
                                            disabled={Boolean(busyId)}
                                            onClick={() => void handleManualConfirm(row, true)}
                                          >
                                            {tr('Miễn phí', 'Waive')}
                                          </button>
                                        )}
                                        <button
                                          type="button"
                                          className={s.rejectBtn}
                                          disabled={Boolean(busyId)}
                                          onClick={() => startReject(row)}
                                        >
                                          <XCircle />
                                          <span>{tr('Từ chối', 'Reject')}</span>
                                        </button>
                                      </div>
                                    ) : pendingReceipt ? (
                                      <div className={s.actions}>
                                        <button
                                          type="button"
                                          className={s.approveBtn}
                                          disabled={Boolean(busyId)}
                                          onClick={() => void handleApprove(row)}
                                        >
                                          {isRowBusy ? (
                                            <LoaderCircle className={s.spin} />
                                          ) : (
                                            <CheckCircle2 />
                                          )}
                                          <span>
                                            {row.payment_status === 'waived'
                                              ? tr('Duyệt đăng ký', 'Approve entry')
                                              : tr('Xác nhận tiền về', 'Confirm paid')}
                                          </span>
                                        </button>
                                        <button
                                          type="button"
                                          className={s.rejectBtn}
                                          disabled={Boolean(busyId)}
                                          onClick={() => startReject(row)}
                                        >
                                          <XCircle />
                                          <span>{tr('Từ chối', 'Reject')}</span>
                                        </button>
                                      </div>
                                    ) : (
                                      <span className={s.doneText}>
                                        {row.reviewed_at
                                          ? formatDateTime(row.reviewed_at, en)
                                          : tr('Chờ biên lai', 'Awaiting upload')}
                                      </span>
                                    )}

                                    <div className={s.manageActions}>
                                      <button
                                        type="button"
                                        className={s.editRowBtn}
                                        aria-label={tr(
                                          `Sửa ${row.team_name}`,
                                          `Edit ${row.team_name}`
                                        )}
                                        disabled={Boolean(busyId)}
                                        onClick={() => startEdit(row)}
                                      >
                                        <Pencil size={14} />
                                        <span>{tr('Sửa', 'Edit')}</span>
                                      </button>
                                      <button
                                        type="button"
                                        className={s.deleteRowBtn}
                                        aria-label={tr(
                                          `Xóa ${row.team_name}`,
                                          `Delete ${row.team_name}`
                                        )}
                                        disabled={Boolean(busyId)}
                                        onClick={() => startDelete(row)}
                                      >
                                        <Trash2 size={14} />
                                        <span>{tr('Xóa', 'Delete')}</span>
                                      </button>
                                    </div>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </main>

      {receiptDialog && (
        <dialog
          ref={receiptDialogRef}
          className={s.dialog}
          aria-labelledby="receipt-dialog-title"
          onCancel={(e) => {
            e.preventDefault();
            closeReceiptDialog();
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) closeReceiptDialog();
          }}
        >
          <div className={s.dialogInner}>
            <div className={s.dialogHead}>
              <div>
                <h2 id="receipt-dialog-title">
                  {tr('Kiểm tra biên lai', 'Inspect payment receipt')}
                </h2>
                <p>
                  {receiptDialog.row.team_name} · {receiptDialog.row.event?.name}
                </p>
              </div>
              <button
                type="button"
                aria-label={tr('Đóng hộp thoại', 'Close dialog')}
                onClick={closeReceiptDialog}
              >
                <X />
              </button>
            </div>

            <div className={s.dialogMeta}>
              <div>
                <span>{tr('Số tiền', 'Amount')}</span>
                <strong>{formatCurrency(receiptDialog.row.payment_amount)}</strong>
              </div>
              <div>
                <span>{tr('Mã đối soát', 'Transfer code')}</span>
                <code>{receiptDialog.row.payment_ref || '—'}</code>
              </div>
              <div>
                <span>{tr('Thời gian gửi', 'Uploaded')}</span>
                <strong>{activeProof ? formatDateTime(activeProof.created_at, en) : '—'}</strong>
              </div>
            </div>

            {receiptDialog.row.proofs.length > 1 && (
              <div className={s.proofTabs} role="tablist">
                {receiptDialog.row.proofs.map((proof, idx) => (
                  <button
                    key={proof.id}
                    type="button"
                    aria-selected={receiptDialog.proofIndex === idx}
                    onClick={() => void openReceiptPreview(receiptDialog.row, idx)}
                  >
                    {tr('Biên lai', 'Receipt')} #{idx + 1}
                    {proof.rejected_at && tr(' · Đã từ chối', ' · Rejected')}
                  </button>
                ))}
              </div>
            )}

            <div className={s.receiptFrame}>
              {receiptDialog.loadingUrl ? (
                <div className={s.frameState}>
                  <LoaderCircle className={s.spin} />
                  <span>{tr('Đang tạo liên kết tạm thời…', 'Creating temporary link…')}</span>
                </div>
              ) : receiptDialog.urlError ? (
                <div className={s.frameError} role="alert">
                  <AlertCircle />
                  <p>{receiptDialog.urlError}</p>
                  <button
                    type="button"
                    className={base.outline}
                    onClick={() =>
                      void openReceiptPreview(receiptDialog.row, receiptDialog.proofIndex)
                    }
                  >
                    {tr('Thử lại', 'Retry')}
                  </button>
                </div>
              ) : receiptDialog.signedUrl ? (
                <img
                  src={receiptDialog.signedUrl}
                  alt={tr('Ảnh biên lai chuyển khoản', 'Bank transfer receipt')}
                  referrerPolicy="no-referrer"
                />
              ) : null}
            </div>

            <div className={s.dialogFooter}>
              {receiptDialog.signedUrl && !receiptDialog.urlError && (
                <a
                  href={receiptDialog.signedUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={s.externalLink}
                >
                  <ExternalLink />
                  {tr('Mở tab mới (hết hạn sau 60s)', 'Open original (expires in 60s)')}
                </a>
              )}

              {activeProof &&
                !activeProof.rejected_at &&
                !activeProof.verified_at &&
                hasPendingReceipt(receiptDialog.row) && (
                  <div className={s.dialogActions}>
                    <button
                      type="button"
                      className={s.rejectBtn}
                      disabled={Boolean(busyId)}
                      onClick={() => startReject(receiptDialog.row)}
                    >
                      <XCircle />
                      {tr('Từ chối', 'Reject')}
                    </button>
                    <button
                      type="button"
                      className={s.approveBtn}
                      disabled={Boolean(busyId)}
                      onClick={() => void handleApprove(receiptDialog.row)}
                    >
                      {busyId === receiptDialog.row.id ? (
                        <LoaderCircle className={s.spin} />
                      ) : (
                        <CheckCircle2 />
                      )}
                      {tr('Xác nhận tiền về', 'Confirm paid')}
                    </button>
                  </div>
                )}
            </div>
          </div>
        </dialog>
      )}

      {rejectTarget && (
        <dialog
          ref={rejectDialogRef}
          className={s.dialog}
          aria-labelledby="reject-dialog-title"
          onCancel={(e) => {
            e.preventDefault();
            closeRejectDialog();
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) closeRejectDialog();
          }}
        >
          <form className={s.dialogInner} onSubmit={handleConfirmReject}>
            <div className={s.dialogHead}>
              <div>
                <h2 id="reject-dialog-title">
                  {rejectTarget.payment_status === 'waived'
                    ? tr('Từ chối đăng ký', 'Reject entry')
                    : tr('Từ chối biên lai', 'Reject payment receipt')}
                </h2>
                <p>
                  {rejectTarget.team_name} · {formatCurrency(rejectTarget.payment_amount)}
                </p>
              </div>
              <button
                type="button"
                aria-label={tr('Đóng hộp thoại', 'Close dialog')}
                onClick={closeRejectDialog}
              >
                <X />
              </button>
            </div>

            <div className={s.quickReasons}>
              {!isManualPendingUnpaid(rejectTarget) &&
                rejectTarget.payment_status !== 'waived' &&
                quickRejectReasons.map((reason) => (
                  <button
                    key={reason}
                    type="button"
                    onClick={() => {
                      setRejectReason(reason);
                      setRejectValidation('');
                    }}
                  >
                    {reason}
                  </button>
                ))}
            </div>

            <label className={s.reasonLabel}>
              {tr('Lý do từ chối gửi tới hồ sơ VĐV', 'Rejection reason')}
              <textarea
                rows={3}
                maxLength={300}
                placeholder={tr(
                  'Nhập lý do cụ thể (ví dụ: sai số tiền, thiếu mã đối soát)…',
                  'Enter specific reason (e.g., wrong amount, missing reference)…'
                )}
                value={rejectReason}
                onChange={(e) => {
                  setRejectReason(e.target.value);
                  if (rejectValidation) setRejectValidation('');
                }}
              />
            </label>

            {rejectValidation && (
              <p className={s.inlineError} role="alert">
                {rejectValidation}
              </p>
            )}

            <div className={s.dialogFooter}>
              <button
                type="button"
                className={base.outline}
                disabled={Boolean(busyId)}
                onClick={closeRejectDialog}
              >
                {tr('Hủy', 'Cancel')}
              </button>
              <button type="submit" className={s.rejectConfirmBtn} disabled={Boolean(busyId)}>
                {busyId === rejectTarget.id ? <LoaderCircle className={s.spin} /> : <XCircle />}
                {tr('Xác nhận từ chối', 'Confirm rejection')}
              </button>
            </div>
          </form>
        </dialog>
      )}

      {editTarget && (
        <dialog
          ref={editDialogRef}
          className={s.dialog}
          aria-labelledby="edit-dialog-title"
          onCancel={(e) => {
            e.preventDefault();
            closeEditDialog();
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) closeEditDialog();
          }}
        >
          <form className={s.dialogInner} onSubmit={handleConfirmEdit}>
            <div className={s.dialogHead}>
              <div>
                <h2 id="edit-dialog-title">
                  {tr('Chỉnh sửa thông tin VĐV / Đội', 'Edit Player / Team Details')}
                </h2>
                <p>
                  {editTarget.payment_ref || editTarget.event?.name || tr('Hồ sơ đăng ký', 'Entry')}
                </p>
              </div>
              <button
                type="button"
                aria-label={tr('Đóng hộp thoại', 'Close dialog')}
                onClick={closeEditDialog}
              >
                <X />
              </button>
            </div>

            <div className={s.manualField}>
              <label htmlFor="edit-event-select">
                {tr('Nội dung thi đấu', 'Event')} <span className={s.manualReq}>*</span>
              </label>
              <select
                id="edit-event-select"
                className={s.manualSelect}
                value={editEventId}
                disabled={Boolean(busyId) || Boolean(editTarget.paired_entry_id)}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setEditEventId(nextId);
                  setEditValidation('');
                  const nextEv = effectiveEvents.find((ev) => ev.id === nextId);
                  if (!isTieredPairingEvent(nextEv)) {
                    setEditTier('');
                  } else {
                    const nextValidTiers = new Set<string>(
                      PAIRING_PRESETS[getEventPairingConfig(nextEv).preset].tiers
                    );
                    if (editTier && !nextValidTiers.has(editTier)) {
                      setEditTier('');
                    }
                  }
                }}
              >
                {effectiveEvents.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.name}
                    {isTieredPairingEvent(ev) ? tr(' · Chia trình ghép cặp', ' · Tiered draw') : ''}
                  </option>
                ))}
              </select>
              {editTarget.paired_entry_id && (
                <span className={s.manualHint}>
                  {tr(
                    'VĐV đang nằm trong cặp đã chốt — hãy mở khóa ghép cặp nếu cần chuyển sang nội dung khác.',
                    'Unlock committed pairs in Tiered Pairing before moving this player to another event.'
                  )}
                </span>
              )}
            </div>

            <div className={editNeedsPartner ? s.manualGrid2 : s.manualField}>
              <div className={s.manualField}>
                <label htmlFor="edit-athlete-name">
                  {editNeedsPartner
                    ? tr('Họ tên VĐV 1', 'Player 1 name')
                    : tr('Họ tên VĐV', 'Player name')}{' '}
                  <span className={s.manualReq}>*</span>
                </label>
                <input
                  id="edit-athlete-name"
                  type="text"
                  required
                  className={s.manualInput}
                  value={editAthleteName}
                  onChange={(e) => {
                    setEditAthleteName(e.target.value);
                    if (editValidation) setEditValidation('');
                  }}
                />
              </div>

              {editNeedsPartner && (
                <div className={s.manualField}>
                  <label htmlFor="edit-partner-name">
                    {tr('Họ tên VĐV 2', 'Partner name')} <span className={s.manualReq}>*</span>
                  </label>
                  <input
                    id="edit-partner-name"
                    type="text"
                    required
                    className={s.manualInput}
                    value={editPartnerName}
                    onChange={(e) => {
                      setEditPartnerName(e.target.value);
                      if (editValidation) setEditValidation('');
                    }}
                  />
                </div>
              )}
            </div>

            {editEventTiered && (
              <div className={s.manualField}>
                <label htmlFor="edit-pairing-tier">
                  {tr('Hạng trình / Giỏ', 'Skill tier pot')}
                </label>
                <select
                  id="edit-pairing-tier"
                  className={s.manualSelect}
                  value={editTier}
                  disabled={Boolean(busyId)}
                  onChange={(e) => setEditTier(e.target.value)}
                >
                  <option value="">{tr('Chưa phân giỏ', 'Unassigned')}</option>
                  {editPresetConfig.tiers.map((tier) => (
                    <option key={tier} value={tier}>
                      {editPresetConfig.shortLabels[tier] || tier}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className={s.manualGrid2}>
              <div className={s.manualField}>
                <label htmlFor="edit-club">{tr('Câu lạc bộ', 'Club')}</label>
                <input
                  id="edit-club"
                  type="text"
                  className={s.manualInput}
                  placeholder={tr('VD: Tự do / CLB VT', 'e.g. Independent / VT Club')}
                  value={editClub}
                  onChange={(e) => setEditClub(e.target.value)}
                />
              </div>

              <div className={s.manualField}>
                <label htmlFor="edit-phone">{tr('Số điện thoại liên hệ', 'Contact phone')}</label>
                <input
                  id="edit-phone"
                  type="tel"
                  className={s.manualInput}
                  placeholder="0901234567"
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                />
              </div>
            </div>

            <div className={s.manualField}>
              <label htmlFor="edit-admin-notes">{tr('Ghi chú BTC', 'Organizer note')}</label>
              <input
                id="edit-admin-notes"
                type="text"
                className={s.manualInput}
                value={editAdminNotes}
                onChange={(e) => setEditAdminNotes(e.target.value)}
              />
            </div>

            {editValidation && (
              <p className={s.inlineError} role="alert">
                {editValidation}
              </p>
            )}

            <div className={s.dialogFooter}>
              <button
                type="button"
                className={base.outline}
                disabled={Boolean(busyId)}
                onClick={closeEditDialog}
              >
                {tr('Hủy', 'Cancel')}
              </button>
              <button type="submit" className={s.addPrimaryBtn} disabled={Boolean(busyId)}>
                {busyId === editTarget.id ? <LoaderCircle className={s.spin} /> : <Check />}
                <span>{tr('Lưu thay đổi', 'Save changes')}</span>
              </button>
            </div>
          </form>
        </dialog>
      )}

      {deleteTarget && (
        <dialog
          ref={deleteDialogRef}
          className={s.dialog}
          aria-labelledby="delete-dialog-title"
          onCancel={(e) => {
            e.preventDefault();
            closeDeleteDialog();
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) closeDeleteDialog();
          }}
        >
          <div className={s.dialogInner}>
            <div className={s.dialogHead}>
              <div>
                <h2 id="delete-dialog-title">
                  {tr('Xác nhận xóa VĐV / Hồ sơ', 'Confirm Delete Registration')}
                </h2>
                <p>
                  {tr(
                    'Thao tác này sẽ xóa hồ sơ khỏi danh sách đăng ký và danh sách thi đấu (nếu chưa bốc thăm bảng).',
                    'This removes the registration and any un-drawn tournament entry.'
                  )}
                </p>
              </div>
              <button
                type="button"
                aria-label={tr('Đóng hộp thoại', 'Close dialog')}
                onClick={closeDeleteDialog}
              >
                <X />
              </button>
            </div>

            <div className={s.deleteSummaryCard}>
              <strong>{deleteTarget.team_name}</strong>
              <small>
                {[
                  deleteTarget.event?.name,
                  deleteTarget.club || deleteTarget.athlete?.club || tr('Tự do', 'Independent'),
                  registrationStatusLabel(deleteTarget.status),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
            </div>

            {deleteTarget.paired_entry_id && (
              <div className={s.deleteWarningBox} role="note">
                <AlertCircle size={16} />
                <span>
                  {tr(
                    'VĐV này đã được ghép thành cặp chính thức. Khi xóa, hệ thống sẽ tự động tách cặp đó để người đánh cặp quay về danh sách chờ ghép.',
                    'This player belongs to a committed pair. Deleting will unpair their partner back to the pool.'
                  )}
                </span>
              </div>
            )}

            {deleteValidation && (
              <p className={s.inlineError} role="alert">
                {deleteValidation}
              </p>
            )}

            <div className={s.dialogFooter}>
              <button
                type="button"
                className={base.outline}
                disabled={Boolean(busyId)}
                onClick={closeDeleteDialog}
              >
                {tr('Hủy', 'Cancel')}
              </button>
              <button
                type="button"
                className={s.rejectConfirmBtn}
                disabled={Boolean(busyId)}
                onClick={() => void handleConfirmDelete()}
              >
                {busyId === deleteTarget.id ? <LoaderCircle className={s.spin} /> : <Trash2 />}
                <span>{tr('Xóa VĐV / Hồ sơ', 'Delete registration')}</span>
              </button>
            </div>
          </div>
        </dialog>
      )}
    </PublicLayout>
  );
}
