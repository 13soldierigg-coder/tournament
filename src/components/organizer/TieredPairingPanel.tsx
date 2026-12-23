'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeftRight,
  ArrowRight,
  CheckCircle2,
  Columns2,
  List,
  LoaderCircle,
  LockOpen,
  Pencil,
  Pin,
  RefreshCw,
  Scale,
  Search,
  Shuffle,
  Trash2,
  UserPlus,
  UsersRound,
  X,
} from 'lucide-react';
import {
  analyzeTierBalance,
  commitTieredPairs,
  configureEventPairing,
  getEventPairingConfig,
  getPresetsForEventType,
  isValidTierCode,
  loadCommittedEventPairs,
  normalizePresetForEventType,
  PAIRING_PRESETS,
  resetTieredPairs,
  saveRegistrationTiers,
  swapDraftPlayers,
  generateTieredPairs,
  type CommittedPairItem,
  type DraftPair,
  type PairingCandidate,
  type PairingMode,
  type PairingPreset,
  type SwapSlotRef,
  type TierCode,
} from './tieredPairing';
import { isDoublesEvent } from './manualEntries';
import { mapReconciliationError, type EventSummary, type RegistrationRow } from './reconciliation';
import base from '@/components/home/home.module.css';
import s from './registrations.module.css';

type Props = {
  slug: string;
  events: EventSummary[];
  rows: RegistrationRow[];
  initialEventId?: string;
  en: boolean;
  preview: boolean;
  mutationRevision?: number;
  onReload: () => Promise<void>;
  onEventConfigSaved?: (eventId: string, stageConfigs: Record<string, unknown>) => void;
  onPreviewConfigChange?: (
    eventId: string,
    cfg: { pairing_mode: PairingMode; pairing_preset: PairingPreset; avoid_same_club: boolean }
  ) => void;
  onTierUpdate: (assignments: { registration_id: string; pairing_tier: TierCode | null }[]) => void;
  onPreviewCommitPairs?: (eventId: string, entries: CommittedPairItem[]) => void;
  onOpenManualAdd: (eventId: string) => void;
  onEditRegistration?: (registrationId: string) => void;
  onDeleteRegistration?: (registrationId: string) => void;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
};

export default function TieredPairingPanel({
  slug,
  events,
  rows,
  initialEventId,
  en,
  preview,
  mutationRevision = 0,
  onReload,
  onEventConfigSaved,
  onPreviewConfigChange,
  onTierUpdate,
  onPreviewCommitPairs,
  onOpenManualAdd,
  onEditRegistration,
  onDeleteRegistration,
  onNotice,
  onError,
}: Props) {
  const tr = useCallback((vi: string, eng: string) => (en ? eng : vi), [en]);

  const doublesEvents = useMemo(
    () => events.filter((ev) => isDoublesEvent(ev.event_type)),
    [events]
  );

  const [selectedEventId, setSelectedEventId] = useState<string>(
    () =>
      (initialEventId && doublesEvents.some((ev) => ev.id === initialEventId)
        ? initialEventId
        : doublesEvents[0]?.id) || ''
  );

  useEffect(() => {
    if (!doublesEvents.length) {
      setSelectedEventId('');
      return;
    }
    if (!selectedEventId || !doublesEvents.some((ev) => ev.id === selectedEventId)) {
      const next =
        (initialEventId && doublesEvents.find((ev) => ev.id === initialEventId)?.id) ||
        doublesEvents[0].id;
      setSelectedEventId(next);
    }
  }, [doublesEvents, selectedEventId, initialEventId]);

  const selectedEvent = useMemo(
    () => doublesEvents.find((ev) => ev.id === selectedEventId) ?? doublesEvents[0] ?? null,
    [doublesEvents, selectedEventId]
  );

  const eventConfig = useMemo(() => getEventPairingConfig(selectedEvent), [selectedEvent]);
  const availablePresets = useMemo(
    () => getPresetsForEventType(selectedEvent?.event_type),
    [selectedEvent?.event_type]
  );

  const [pendingPreset, setPendingPreset] = useState<PairingPreset>(() => eventConfig.preset);
  const [avoidSameClub, setAvoidSameClub] = useState<boolean>(() => eventConfig.avoidSameClub);
  const [allowOverflow, setAllowOverflow] = useState<boolean>(false);

  useEffect(() => {
    setPendingPreset(eventConfig.preset);
    setAvoidSameClub(eventConfig.avoidSameClub);
  }, [selectedEvent?.id, eventConfig.preset, eventConfig.avoidSameClub]);

  const activePreset = eventConfig.mode === 'draw_tiered' ? eventConfig.preset : pendingPreset;
  const presetConfig = PAIRING_PRESETS[activePreset];

  const [search, setSearch] = useState('');
  const [tierFilter, setTierFilter] = useState<'all' | 'unassigned' | TierCode>('all');
  const [rosterView, setRosterView] = useState<'pots' | 'list'>('pots');
  const [listSort, setListSort] = useState<'tier' | 'name'>('tier');
  const [busyAction, setBusyAction] = useState('');

  const [pinnedPairs, setPinnedPairs] = useState<[string, string][]>([]);
  const [pinStarterId, setPinStarterId] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ pairs: DraftPair[]; unpaired: PairingCandidate[] } | null>(
    null
  );
  const [swapSelection, setSwapSelection] = useState<SwapSlotRef | null>(null);

  const [committedEntries, setCommittedEntries] = useState<CommittedPairItem[]>([]);
  const [hasDrawMatches, setHasDrawMatches] = useState(false);
  const [loadingCommitted, setLoadingCommitted] = useState(false);
  const [savingTierIds, setSavingTierIds] = useState<Record<string, boolean>>({});
  const tierReqSeqRef = useRef<Record<string, number>>({});
  const committedTierRef = useRef<Record<string, TierCode | null>>({});
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  const hasPendingTierSaves = useMemo(
    () => Object.values(savingTierIds).some(Boolean),
    [savingTierIds]
  );

  const fetchCommitted = useCallback(async () => {
    if (!selectedEvent?.id) {
      setCommittedEntries([]);
      setHasDrawMatches(false);
      return;
    }

    if (preview) {
      try {
        const stored = JSON.parse(
          localStorage.getItem('vt-preview-entries:v1:' + slug) || 'null'
        ) as Record<string, CommittedPairItem[]> | null;
        setCommittedEntries(stored?.[selectedEvent.id] ?? []);
      } catch {
        setCommittedEntries([]);
      }
      setHasDrawMatches(false);
      return;
    }

    setLoadingCommitted(true);
    try {
      const result = await loadCommittedEventPairs(selectedEvent.id);
      setCommittedEntries(result.entries);
      setHasDrawMatches(result.hasDrawMatches);
    } catch (err) {
      onErrorRef.current(mapReconciliationError(err, en));
    } finally {
      setLoadingCommitted(false);
    }
  }, [selectedEvent?.id, preview, slug, en]);

  useEffect(() => {
    setDraft(null);
    setSwapSelection(null);
    setPinnedPairs([]);
    setPinStarterId(null);
    setSearch('');
    setTierFilter('all');
  }, [selectedEvent?.id]);

  useEffect(() => {
    void fetchCommitted();
  }, [fetchCommitted]);

  useEffect(() => {
    if (!mutationRevision) return;
    setDraft(null);
    setSwapSelection(null);
    setPinStarterId(null);
    void fetchCommitted();
  }, [mutationRevision, fetchCommitted]);

  const approvedCandidates: PairingCandidate[] = useMemo(() => {
    if (!selectedEvent) return [];
    return rows
      .filter((r) => r.event_id === selectedEvent.id && r.status === 'approved')
      .map((r) => {
        const rawTier = r.pairing_tier?.toUpperCase();
        return {
          id: r.id,
          athleteId: r.athlete_id,
          name: r.athlete?.full_name || r.team_name,
          club: r.club || r.athlete?.club || null,
          pairingTier: isValidTierCode(rawTier) ? rawTier : null,
          pairedEntryId: r.paired_entry_id ?? null,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  }, [rows, selectedEvent]);

  const candidateById = useMemo(
    () => new Map(approvedCandidates.map((p) => [p.id, p])),
    [approvedCandidates]
  );

  const validPinnedPairs = useMemo(() => {
    const used = new Set<string>();
    const valid: [string, string][] = [];
    for (const [id1, id2] of pinnedPairs) {
      if (used.has(id1) || used.has(id2)) continue;
      if (!candidateById.has(id1) || !candidateById.has(id2)) continue;
      used.add(id1);
      used.add(id2);
      valid.push([id1, id2]);
    }
    return valid;
  }, [pinnedPairs, candidateById]);

  const pinnedIdSet = useMemo(() => {
    const set = new Set<string>();
    for (const [a, b] of validPinnedPairs) {
      set.add(a);
      set.add(b);
    }
    return set;
  }, [validPinnedPairs]);

  const balance = useMemo(
    () => analyzeTierBalance(approvedCandidates, activePreset, validPinnedPairs),
    [approvedCandidates, activePreset, validPinnedPairs]
  );

  const mixedGenderCounts = useMemo(() => {
    if (!presetConfig.isMixed) return null;
    let male = 0;
    let female = 0;
    for (const tier of presetConfig.tiers) {
      const count = balance.countsByTier[tier] ?? 0;
      if (tier.startsWith('M')) male += count;
      else if (tier.startsWith('F')) female += count;
    }
    return { male, female };
  }, [presetConfig, balance.countsByTier]);

  const mixedTierSplit = useMemo(() => {
    if (!presetConfig.isMixed) return null;
    return {
      male: presetConfig.tiers.filter((tier) => tier.startsWith('M')),
      female: presetConfig.tiers.filter((tier) => tier.startsWith('F')),
    };
  }, [presetConfig]);

  const searchMatchedCandidates = useMemo(() => {
    const clean = search.trim().toLowerCase();
    if (!clean) return approvedCandidates;
    return approvedCandidates.filter((player) =>
      `${player.name} ${player.club || ''}`.toLowerCase().includes(clean)
    );
  }, [approvedCandidates, search]);

  const validTiersSet = useMemo(() => new Set<TierCode>(presetConfig.tiers), [presetConfig.tiers]);

  const unassignedPotCandidates = useMemo(
    () =>
      searchMatchedCandidates.filter(
        (player) => !player.pairingTier || !validTiersSet.has(player.pairingTier)
      ),
    [searchMatchedCandidates, validTiersSet]
  );

  const potPlayersByTier = useMemo(() => {
    const map = new Map<TierCode, PairingCandidate[]>();
    for (const tier of presetConfig.tiers) {
      map.set(tier, []);
    }
    for (const player of searchMatchedCandidates) {
      if (player.pairingTier && map.has(player.pairingTier)) {
        map.get(player.pairingTier)!.push(player);
      }
    }
    return map;
  }, [searchMatchedCandidates, presetConfig.tiers]);

  const filteredCandidates = useMemo(() => {
    const items = searchMatchedCandidates.filter((player) => {
      const assignedTier =
        player.pairingTier && validTiersSet.has(player.pairingTier) ? player.pairingTier : null;
      if (tierFilter === 'unassigned' && assignedTier !== null) return false;
      if (tierFilter !== 'all' && tierFilter !== 'unassigned' && assignedTier !== tierFilter) {
        return false;
      }
      return true;
    });

    if (listSort === 'name') {
      return items;
    }

    const rankByTier = new Map<TierCode, number>(
      presetConfig.tiers.map((tier, idx) => [tier, idx])
    );
    return [...items].sort((a, b) => {
      const aTier = a.pairingTier && validTiersSet.has(a.pairingTier) ? a.pairingTier : null;
      const bTier = b.pairingTier && validTiersSet.has(b.pairingTier) ? b.pairingTier : null;
      const aRank = aTier === null ? -1 : (rankByTier.get(aTier) ?? 99);
      const bRank = bTier === null ? -1 : (rankByTier.get(bTier) ?? 99);
      if (aRank !== bRank) return aRank - bRank;
      return a.name.localeCompare(b.name, 'vi');
    });
  }, [searchMatchedCandidates, validTiersSet, tierFilter, listSort, presetConfig.tiers]);

  const groupedListCandidates = useMemo(() => {
    if (listSort !== 'tier') return null;
    const groups: {
      key: string;
      label: string;
      gender: 'male' | 'female' | 'neutral';
      items: PairingCandidate[];
    }[] = [];
    const byKey = new Map<string, (typeof groups)[number]>();

    for (const player of filteredCandidates) {
      const validTier =
        player.pairingTier && validTiersSet.has(player.pairingTier) ? player.pairingTier : null;
      const key = validTier ?? 'unassigned';
      let bucket = byKey.get(key);
      if (!bucket) {
        const gender = validTier?.startsWith('M')
          ? 'male'
          : validTier?.startsWith('F')
            ? 'female'
            : 'neutral';
        bucket = {
          key,
          label: validTier
            ? presetConfig.shortLabels[validTier] || validTier
            : tr('Chưa phân trình', 'Unassigned'),
          gender,
          items: [],
        };
        byKey.set(key, bucket);
        groups.push(bucket);
      }
      bucket.items.push(player);
    }

    return groups;
  }, [listSort, filteredCandidates, validTiersSet, presetConfig.shortLabels, tr]);

  const handleToggleMode = async (
    nextMode: PairingMode,
    nextPreset: PairingPreset,
    nextAvoidClub: boolean
  ) => {
    if (!selectedEvent || busyAction || hasPendingTierSaves) return;
    setBusyAction('config');
    onNotice('');
    onError('');

    try {
      if (preview) {
        onPreviewConfigChange?.(selectedEvent.id, {
          pairing_mode: nextMode,
          pairing_preset: nextPreset,
          avoid_same_club: nextAvoidClub,
        });
      } else {
        const nextConfigs = await configureEventPairing({
          eventId: selectedEvent.id,
          mode: nextMode,
          preset: nextPreset,
          avoidSameClub: nextAvoidClub,
        });
        if (onEventConfigSaved) {
          onEventConfigSaved(selectedEvent.id, nextConfigs);
        } else {
          await onReload();
        }
      }
      setDraft(null);
      setSwapSelection(null);
      onNotice(
        nextMode === 'draw_tiered'
          ? tr(
              'Đã cập nhật quy tắc chia trình – bốc thăm ghép cặp cho nội dung.',
              'Updated tiered pairing configuration for this event.'
            )
          : tr(
              'Đã chuyển nội dung về hình thức đôi cố định.',
              'Switched event back to fixed-pair mode.'
            )
      );
    } catch (err) {
      onError(mapReconciliationError(err, en));
    } finally {
      setBusyAction('');
    }
  };

  const handleAssignTier = async (registrationId: string, tier: TierCode | null) => {
    if (!selectedEvent || busyAction || hasDrawMatches) return;
    if (!savingTierIds[registrationId]) {
      committedTierRef.current[registrationId] =
        candidateById.get(registrationId)?.pairingTier ?? null;
    }
    const seq = (tierReqSeqRef.current[registrationId] || 0) + 1;
    tierReqSeqRef.current[registrationId] = seq;

    onError('');
    onTierUpdate([{ registration_id: registrationId, pairing_tier: tier }]);
    setDraft(null);
    setSwapSelection(null);

    if (preview) {
      committedTierRef.current[registrationId] = tier;
      return;
    }

    setSavingTierIds((prev) => ({ ...prev, [registrationId]: true }));
    try {
      await saveRegistrationTiers({
        eventId: selectedEvent.id,
        assignments: [{ registration_id: registrationId, pairing_tier: tier }],
      });
      if (tierReqSeqRef.current[registrationId] === seq) {
        committedTierRef.current[registrationId] = tier;
      }
    } catch (err) {
      if (tierReqSeqRef.current[registrationId] === seq) {
        onTierUpdate([
          {
            registration_id: registrationId,
            pairing_tier: committedTierRef.current[registrationId] ?? null,
          },
        ]);
        onError(mapReconciliationError(err, en));
      }
    } finally {
      if (tierReqSeqRef.current[registrationId] === seq) {
        setSavingTierIds((prev) => {
          const next = { ...prev };
          delete next[registrationId];
          return next;
        });
      }
    }
  };

  const handleBulkAssignUnassigned = async (targetTier: TierCode) => {
    if (!selectedEvent || busyAction || hasPendingTierSaves || hasDrawMatches) return;
    const validTiers = new Set<TierCode>(presetConfig.tiers);
    const targets = approvedCandidates.filter(
      (p) => !p.pairingTier || !validTiers.has(p.pairingTier)
    );
    if (!targets.length) return;

    setBusyAction('bulk-tier');
    onNotice('');
    onError('');

    const prevAssignments = targets.map((p) => ({
      registration_id: p.id,
      pairing_tier: p.pairingTier,
    }));
    const assignments = targets.map((p) => ({
      registration_id: p.id,
      pairing_tier: targetTier,
    }));

    onTierUpdate(assignments);
    setDraft(null);
    setSwapSelection(null);

    try {
      if (!preview) {
        await saveRegistrationTiers({ eventId: selectedEvent.id, assignments });
      }
      for (const item of assignments) {
        committedTierRef.current[item.registration_id] = item.pairing_tier;
      }
      onNotice(
        tr(
          `Đã gán ${assignments.length} VĐV vào giỏ ${presetConfig.shortLabels[targetTier] || targetTier}.`,
          `Assigned ${assignments.length} players to tier ${targetTier}.`
        )
      );
    } catch (err) {
      onTierUpdate(prevAssignments);
      onError(mapReconciliationError(err, en));
    } finally {
      setBusyAction('');
    }
  };

  const handlePinAction = (playerId: string) => {
    if (hasDrawMatches) return;
    if (pinnedIdSet.has(playerId)) {
      setPinnedPairs((prev) => prev.filter(([a, b]) => a !== playerId && b !== playerId));
      setDraft(null);
      return;
    }
    if (!pinStarterId) {
      setPinStarterId(playerId);
      return;
    }
    if (pinStarterId === playerId) {
      setPinStarterId(null);
      return;
    }
    setPinnedPairs((prev) => [...prev, [pinStarterId, playerId]]);
    setPinStarterId(null);
    setDraft(null);
  };

  const handleRunDraw = () => {
    onNotice('');
    onError('');
    setSwapSelection(null);
    const result = generateTieredPairs({
      players: approvedCandidates,
      preset: activePreset,
      pinnedPairs: validPinnedPairs,
      avoidSameClub,
      allowOverflow,
    });
    setDraft(result);
  };

  const handleSlotClick = (slot: SwapSlotRef) => {
    if (!draft) return;
    if (!swapSelection) {
      setSwapSelection(slot);
      return;
    }
    if (
      (swapSelection.kind === 'pair' &&
        slot.kind === 'pair' &&
        swapSelection.pairIndex === slot.pairIndex &&
        swapSelection.side === slot.side) ||
      (swapSelection.kind === 'unpaired' &&
        slot.kind === 'unpaired' &&
        swapSelection.playerId === slot.playerId)
    ) {
      setSwapSelection(null);
      return;
    }

    setDraft(swapDraftPlayers(draft, swapSelection, slot, activePreset));
    setSwapSelection(null);
  };

  const handleCommitPairs = async () => {
    if (!selectedEvent || !draft || draft.pairs.length === 0 || busyAction) return;
    setBusyAction('commit');
    onNotice('');
    onError('');

    try {
      if (preview) {
        const committed: CommittedPairItem[] = draft.pairs.map((pair, idx) => ({
          id: `preview-pair-${selectedEvent.id}-${idx + 1}-${Date.now()}`,
          name: `${pair.p1.name} / ${pair.p2.name}`,
          club:
            pair.p1.club && pair.p2.club
              ? pair.p1.club.toLowerCase() === pair.p2.club.toLowerCase()
                ? pair.p1.club
                : `${pair.p1.club} / ${pair.p2.club}`
              : pair.p1.club || pair.p2.club || null,
          athleteIds: [pair.p1.athleteId, pair.p2.athleteId],
        }));
        onPreviewCommitPairs?.(selectedEvent.id, committed);
        setCommittedEntries(committed);
        setDraft(null);
        setSwapSelection(null);
        onNotice(
          tr(
            `Đã chốt ${committed.length} đôi chính thức cho nội dung ${selectedEvent.name} (chế độ xem trước). Sang trang Bốc thăm để chia bảng.`,
            `Committed ${committed.length} pairs for ${selectedEvent.name} (preview). Go to Draw to arrange groups.`
          )
        );
        return;
      }

      const created = await commitTieredPairs({
        eventId: selectedEvent.id,
        pairs: draft.pairs.map((pair) => ({
          reg1_id: pair.p1.id,
          reg2_id: pair.p2.id,
        })),
      });
      await Promise.all([onReload(), fetchCommitted()]);
      setDraft(null);
      setSwapSelection(null);
      onNotice(
        tr(
          `Đã chốt ${created} đôi chính thức vào danh sách thi đấu. Có thể sang trang Bốc thăm chia bảng ngay.`,
          `Committed ${created} official pairs. Ready for group/knockout draw.`
        )
      );
    } catch (err) {
      onError(mapReconciliationError(err, en));
    } finally {
      setBusyAction('');
    }
  };

  const handleResetCommitted = async () => {
    if (!selectedEvent || busyAction || hasDrawMatches) return;
    setBusyAction('reset');
    onNotice('');
    onError('');

    try {
      if (preview) {
        onPreviewCommitPairs?.(selectedEvent.id, []);
        setCommittedEntries([]);
      } else {
        await resetTieredPairs(selectedEvent.id);
        await Promise.all([onReload(), fetchCommitted()]);
      }
      onNotice(
        tr(
          'Đã mở khóa danh sách đôi. Bạn có thể điều chỉnh trình và bốc thăm ghép cặp lại.',
          'Unlocked committed pairs. You can adjust tiers and draw again.'
        )
      );
    } catch (err) {
      onError(mapReconciliationError(err, en));
    } finally {
      setBusyAction('');
    }
  };

  const drawUrl = preview
    ? `/preview/${encodeURIComponent(slug)}/draw`
    : `/admin/tournaments/${encodeURIComponent(slug)}/draw`;

  if (!doublesEvents.length) {
    return (
      <section className={s.pairingCard}>
        <div className={s.emptyState}>
          <UsersRound />
          <p>
            {tr(
              'Giải đấu chưa có nội dung đánh đôi (Đôi Nam, Đôi Nữ hoặc Đôi Nam Nữ) để chia trình ghép cặp.',
              'This tournament has no doubles events for tiered pairing.'
            )}
          </p>
        </div>
      </section>
    );
  }

  return (
    <div className={s.pairingStack}>
      <section
        className={s.pairingCard}
        aria-label={tr('Cấu hình chia trình ghép cặp', 'Tiered pairing configuration')}
      >
        <div className={s.pairingHead}>
          <div>
            <h2>{tr('Chia trình – Bốc thăm ghép cặp', 'Tiered Pairing Draw')}</h2>
            <p>
              {tr(
                'Phân giỏ trình độ A / B / C / D cho VĐV đăng ký lẻ, kiểm tra cân bằng quân số và bốc thăm ghép thành đôi chính thức.',
                'Classify individual entries into skill-tier pots, check mirror balance, and draw official doubles pairs.'
              )}
            </p>
          </div>
          {selectedEvent && (
            <div className={s.pairingHeadActions}>
              <span
                className={s.pairingModePill}
                data-active={eventConfig.mode === 'draw_tiered' ? 'true' : undefined}
              >
                {eventConfig.mode === 'draw_tiered'
                  ? tr('Đang bật chia trình ghép cặp', 'Tiered pairing active')
                  : tr('Đang dùng đôi cố định', 'Fixed pair mode')}
              </span>
              {hasDrawMatches && (
                <span className={s.pairingWarnPill}>
                  {tr('Đã bốc bảng · Đã khóa ghép cặp', 'Bracket drawn · Locked')}
                </span>
              )}
            </div>
          )}
        </div>

        <div className={s.pairingControlsGrid}>
          <div className={s.manualField}>
            <label htmlFor="pairing-event-select">
              {tr('Chọn nội dung đánh đôi', 'Select doubles event')}
            </label>
            <select
              id="pairing-event-select"
              className={s.manualSelect}
              value={selectedEvent?.id || ''}
              onChange={(e) => {
                const nextId = e.target.value;
                setSelectedEventId(nextId);
                const nextEv = doublesEvents.find((ev) => ev.id === nextId);
                setPendingPreset(getEventPairingConfig(nextEv).preset);
              }}
            >
              {doublesEvents.map((ev) => {
                const evCfg = getEventPairingConfig(ev);
                return (
                  <option key={ev.id} value={ev.id}>
                    {ev.name} —{' '}
                    {evCfg.mode === 'draw_tiered'
                      ? tr('Chia trình ghép cặp', 'Tiered draw')
                      : tr('Đôi cố định', 'Fixed pair')}
                  </option>
                );
              })}
            </select>
          </div>

          <div className={s.manualField}>
            <label htmlFor="pairing-preset-select">
              {tr('Quy tắc ghép bậc trình', 'Symmetric pairing rule')}
            </label>
            <select
              id="pairing-preset-select"
              className={s.manualSelect}
              value={activePreset}
              disabled={Boolean(busyAction) || hasDrawMatches}
              onChange={(e) => {
                const nextPreset = e.target.value as PairingPreset;
                setPendingPreset(nextPreset);
                if (eventConfig.mode === 'draw_tiered') {
                  void handleToggleMode('draw_tiered', nextPreset, avoidSameClub);
                }
              }}
            >
              {availablePresets.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {en ? preset.nameEn : preset.nameVi}
                </option>
              ))}
            </select>
            <span className={s.manualHint}>
              {en ? presetConfig.shortDescEn : presetConfig.shortDescVi}
            </span>
          </div>
        </div>

        {eventConfig.mode !== 'draw_tiered' ? (
          <div className={s.pairingActivateBar}>
            <div>
              <strong>
                {tr(
                  'Nội dung này đang ở chế độ đăng ký đôi cố định.',
                  'This event currently uses fixed-pair registration.'
                )}
              </strong>
              <p>
                {tr(
                  'Bật chế độ Chia trình – Bốc thăm ghép cặp để nhận danh sách VĐV cá nhân (tối đa gấp đôi số đôi), phân giỏ A/B/C/D và quay ghép cặp.',
                  'Enable tiered pairing to accept individual players (up to 2x pair cap), assign tier pots, and draw pairs.'
                )}
              </p>
            </div>
            <button
              type="button"
              className={s.addPrimaryBtn}
              disabled={Boolean(busyAction) || hasDrawMatches || !selectedEvent}
              onClick={() => {
                const targetPreset = normalizePresetForEventType(
                  selectedEvent?.event_type,
                  pendingPreset
                );
                void handleToggleMode('draw_tiered', targetPreset, avoidSameClub);
              }}
            >
              {busyAction === 'config' ? <LoaderCircle className={s.spin} /> : <Shuffle />}
              <span>{tr('Bật chế độ chia trình ghép cặp', 'Enable tiered pairing mode')}</span>
            </button>
          </div>
        ) : (
          <div className={s.pairingSubToolbar}>
            <div className={s.pairingCheckGroup}>
              <label className={s.pairingCheckbox}>
                <input
                  type="checkbox"
                  checked={avoidSameClub}
                  disabled={Boolean(busyAction) || hasDrawMatches}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setAvoidSameClub(checked);
                    void handleToggleMode('draw_tiered', activePreset, checked);
                  }}
                />
                <span>
                  {tr('Ưu tiên tránh ghép 2 VĐV cùng CLB', 'Avoid pairing same-club players')}
                </span>
              </label>

              <label className={s.pairingCheckbox}>
                <input
                  type="checkbox"
                  checked={allowOverflow}
                  disabled={hasDrawMatches}
                  onChange={(e) => setAllowOverflow(e.target.checked)}
                />
                <span>
                  {tr(
                    'Cho phép ghép vớt bậc kế cận khi các giỏ lệch quân số',
                    'Allow adjacent-tier overflow pairing when pots are imbalanced'
                  )}
                </span>
              </label>
            </div>

            <div className={s.pairingQuickBtns}>
              {selectedEvent && !hasDrawMatches && (
                <button
                  type="button"
                  className={s.navChip}
                  onClick={() => onOpenManualAdd(selectedEvent.id)}
                >
                  <UserPlus size={16} />
                  <span>{tr('Thêm VĐV vào nội dung', 'Add players')}</span>
                </button>
              )}
              {approvedCandidates.length === 0 && !committedEntries.length && !hasDrawMatches && (
                <button
                  type="button"
                  className={base.outline}
                  disabled={Boolean(busyAction)}
                  onClick={() => void handleToggleMode('fixed_pair', activePreset, avoidSameClub)}
                >
                  {tr('Đổi lại Đôi cố định', 'Switch to fixed pair')}
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      {eventConfig.mode === 'draw_tiered' && (
        <>
          <section
            className={s.pairingCard}
            aria-label={tr(
              'Phân trình và cân bằng giỏ vận động viên',
              'Player tiering and mirror-pot balance'
            )}
          >
            <div className={s.pairingSectionHead}>
              <div>
                <h3>
                  {tr(
                    `Phân trình & Cân bằng giỏ VĐV (${approvedCandidates.length})`,
                    `Player Tiers & Mirror-Pot Balance (${approvedCandidates.length})`
                  )}
                </h3>
                <p className={s.tabularCopy}>
                  {tr(
                    `Đã phân trình ${balance.assignedPlayers}/${balance.totalPlayers} · Dự kiến bốc chuẩn ${balance.strictPairsCount} đôi`,
                    `${balance.assignedPlayers}/${balance.totalPlayers} tiered · ${balance.strictPairsCount} strict pairs ready`
                  )}
                  {mixedGenderCounts
                    ? tr(
                        ` · Nam: ${mixedGenderCounts.male} · Nữ: ${mixedGenderCounts.female}`,
                        ` · Men: ${mixedGenderCounts.male} · Women: ${mixedGenderCounts.female}`
                      )
                    : ''}
                  {selectedEvent
                    ? tr(
                        ` (Giới hạn ${selectedEvent.max_entries} đôi / ${selectedEvent.max_entries * 2} VĐV)`,
                        ` (Cap: ${selectedEvent.max_entries} pairs / ${selectedEvent.max_entries * 2} players)`
                      )
                    : ''}
                </p>
              </div>

              <div className={s.pairingSectionTools}>
                <div
                  className={s.pairingViewToggle}
                  role="group"
                  aria-label={tr('Chế độ hiển thị danh sách phân trình', 'Roster view mode')}
                >
                  <button
                    type="button"
                    aria-pressed={rosterView === 'pots'}
                    onClick={() => setRosterView('pots')}
                  >
                    <Columns2 size={15} />
                    <span>{tr('Bảng cặp giỏ', 'Mirror pots')}</span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={rosterView === 'list'}
                    onClick={() => setRosterView('list')}
                  >
                    <List size={15} />
                    <span>{tr('Danh sách', 'List view')}</span>
                  </button>
                </div>

                {balance.unassignedPlayers > 0 && !hasDrawMatches && !presetConfig.isMixed && (
                  <button
                    type="button"
                    className={s.navChip}
                    disabled={Boolean(busyAction)}
                    onClick={() => void handleBulkAssignUnassigned(presetConfig.tiers[0])}
                  >
                    {tr(
                      `Gán ${balance.unassignedPlayers} VĐV chưa xếp vào ${presetConfig.shortLabels[presetConfig.tiers[0]] || presetConfig.tiers[0]}`,
                      `Assign ${balance.unassignedPlayers} unassigned to ${presetConfig.tiers[0]}`
                    )}
                  </button>
                )}
              </div>
            </div>

            {mixedGenderCounts &&
              balance.assignedPlayers > 0 &&
              mixedGenderCounts.male !== mixedGenderCounts.female && (
                <div className={s.pairingInfoNote}>
                  <AlertCircle size={16} />
                  <span>
                    {tr(
                      `Quân số đã gán đang lệch giới tính (${mixedGenderCounts.male} Nam · ${mixedGenderCounts.female} Nữ) — mỗi đôi Nam Nữ luôn ghép 1 Nam + 1 Nữ.`,
                      `Assigned gender counts are uneven (${mixedGenderCounts.male} Men · ${mixedGenderCounts.female} Women) — mixed pairs always require 1 Man + 1 Woman.`
                    )}
                  </span>
                </div>
              )}

            {balance.hasOddTotal && (
              <div className={s.pairingInfoNote}>
                <AlertCircle size={16} />
                <span>
                  {tr(
                    `Tổng số VĐV hiện là số lẻ (${balance.totalPlayers}), sau khi ghép sẽ còn 1 VĐV chưa có bạn đôi.`,
                    `Total approved players is odd (${balance.totalPlayers}); 1 player will remain unpaired.`
                  )}
                </span>
              </div>
            )}

            {pinStarterId && (
              <div className={s.pairingPinBanner} role="status">
                <Pin size={15} />
                <span>
                  {tr(
                    `Đang chọn ${candidateById.get(pinStarterId)?.name || ''} để ghép cố định — bấm "Ghép" ở dòng VĐV thứ 2.`,
                    `Selected ${candidateById.get(pinStarterId)?.name || ''} — click "Pair" on another player.`
                  )}
                </span>
                <button type="button" onClick={() => setPinStarterId(null)}>
                  <X size={15} />
                </button>
              </div>
            )}

            {validPinnedPairs.length > 0 && (
              <div className={s.pinnedStrip}>
                <strong>
                  {tr('Cặp ghép cố định (ưu tiên giữ nguyên khi quay):', 'Pinned pairs:')}
                </strong>
                <div className={s.pinnedList}>
                  {validPinnedPairs.map(([id1, id2]) => {
                    const p1 = candidateById.get(id1);
                    const p2 = candidateById.get(id2);
                    if (!p1 || !p2) return null;
                    return (
                      <span key={`${id1}-${id2}`} className={s.pinnedChip}>
                        <Pin size={13} />
                        <span>
                          {p1.name} / {p2.name}
                        </span>
                        {!hasDrawMatches && (
                          <button
                            type="button"
                            aria-label={tr('Bỏ ghép cố định', 'Unpin pair')}
                            onClick={() => {
                              setPinnedPairs((prev) =>
                                prev.filter(([a, b]) => !(a === id1 && b === id2))
                              );
                              setDraft(null);
                            }}
                          >
                            <X size={13} />
                          </button>
                        )}
                      </span>
                    );
                  })}
                </div>
              </div>
            )}

            <div className={s.controls}>
              <label className={s.searchBox}>
                <Search />
                <input
                  type="search"
                  placeholder={tr('Tìm tên VĐV hoặc CLB…', 'Search player or club…')}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </label>

              {rosterView === 'list' && (
                <div
                  className={s.pairingSortToggle}
                  role="group"
                  aria-label={tr('Sắp xếp danh sách', 'Sort roster')}
                >
                  <button
                    type="button"
                    aria-pressed={listSort === 'tier'}
                    onClick={() => setListSort('tier')}
                  >
                    {tr('Theo trình', 'By tier')}
                  </button>
                  <button
                    type="button"
                    aria-pressed={listSort === 'name'}
                    onClick={() => setListSort('name')}
                  >
                    {tr('Tên A–Z', 'Name A–Z')}
                  </button>
                </div>
              )}
            </div>

            {rosterView === 'list' && (
              <div
                className={s.filterTabs}
                role="group"
                aria-label={tr('Lọc theo giỏ trình', 'Filter by tier')}
              >
                <button
                  type="button"
                  className={s.filterTab}
                  aria-pressed={tierFilter === 'all'}
                  onClick={() => setTierFilter('all')}
                >
                  <span>{tr('Tất cả', 'All')}</span>
                  <b>{approvedCandidates.length}</b>
                </button>
                <button
                  type="button"
                  className={s.filterTab}
                  aria-pressed={tierFilter === 'unassigned'}
                  onClick={() => setTierFilter('unassigned')}
                >
                  <span>{tr('Chưa gán', 'Unassigned')}</span>
                  <b>{balance.unassignedPlayers}</b>
                </button>
                {presetConfig.tiers.map((tier) => (
                  <button
                    key={tier}
                    type="button"
                    className={s.filterTab}
                    aria-pressed={tierFilter === tier}
                    onClick={() => setTierFilter(tier)}
                  >
                    <span>{presetConfig.shortLabels[tier] || tier}</span>
                    <b>{balance.countsByTier[tier]}</b>
                  </button>
                ))}
              </div>
            )}

            {!approvedCandidates.length ? (
              <div className={s.emptyState}>
                <UsersRound />
                <p>
                  {tr(
                    'Chưa có VĐV nào được duyệt cho nội dung này. Hãy thêm VĐV thủ công hoặc duyệt thanh toán ở tab Hồ sơ & Đối soát.',
                    'No approved individual players in this event yet. Add players manually or approve registrations first.'
                  )}
                </p>
                {selectedEvent && (
                  <button
                    type="button"
                    className={s.addPrimaryBtn}
                    onClick={() => onOpenManualAdd(selectedEvent.id)}
                  >
                    <UserPlus />
                    <span>{tr('Thêm VĐV vào nội dung', 'Add players to this event')}</span>
                  </button>
                )}
              </div>
            ) : !searchMatchedCandidates.length ||
              (rosterView === 'list' && !filteredCandidates.length) ? (
              <div className={s.emptyState}>
                <UsersRound />
                <p>
                  {tr('Không có VĐV nào khớp bộ lọc hiện tại.', 'No players match your filter.')}
                </p>
              </div>
            ) : rosterView === 'pots' ? (
              <div className={s.mirrorWorkspace}>
                {unassignedPotCandidates.length > 0 && (
                  <div className={s.unassignedInbox}>
                    <div className={s.unassignedInboxHead}>
                      <strong>
                        {tr(
                          `Chưa phân trình (${unassignedPotCandidates.length})`,
                          `Unassigned players (${unassignedPotCandidates.length})`
                        )}
                      </strong>
                      <span>
                        {tr(
                          'Chọn giỏ trình để đưa VĐV vào bảng đối ứng bên dưới.',
                          'Assign a tier below to move players into opposing mirror pots.'
                        )}
                      </span>
                    </div>
                    <div className={s.tierRosterList}>
                      {unassignedPotCandidates.map((player) => {
                        const isPinned = pinnedIdSet.has(player.id);
                        const isPinStarter = pinStarterId === player.id;
                        const pinShowLabel = isPinned || isPinStarter || Boolean(pinStarterId);
                        return (
                          <div
                            key={player.id}
                            className={s.tierRosterRow}
                            data-pinned={isPinned ? 'true' : undefined}
                          >
                            <div className={s.tierPlayerInfo}>
                              <strong>{player.name}</strong>
                              <small>{player.club || tr('Tự do', 'Independent')}</small>
                            </div>

                            {mixedTierSplit ? (
                              <div
                                className={s.tierMixedGroups}
                                role="group"
                                aria-label={tr(
                                  `Chọn giỏ trình cho ${player.name}`,
                                  `Select tier for ${player.name}`
                                )}
                              >
                                {activePreset === 'xd_gender' ? (
                                  <>
                                    <button
                                      type="button"
                                      className={s.tierChipBtn}
                                      data-gender="male"
                                      aria-pressed={player.pairingTier === 'M'}
                                      aria-label={tr('Nam', 'Men')}
                                      disabled={hasDrawMatches || Boolean(busyAction)}
                                      onClick={() =>
                                        void handleAssignTier(
                                          player.id,
                                          player.pairingTier === 'M' ? null : 'M'
                                        )
                                      }
                                    >
                                      {tr('Nam', 'Men')}
                                    </button>
                                    <button
                                      type="button"
                                      className={s.tierChipBtn}
                                      data-gender="female"
                                      aria-pressed={player.pairingTier === 'F'}
                                      aria-label={tr('Nữ', 'Women')}
                                      disabled={hasDrawMatches || Boolean(busyAction)}
                                      onClick={() =>
                                        void handleAssignTier(
                                          player.id,
                                          player.pairingTier === 'F' ? null : 'F'
                                        )
                                      }
                                    >
                                      {tr('Nữ', 'Women')}
                                    </button>
                                  </>
                                ) : (
                                  <>
                                    <div className={s.tierGenderTrack} data-gender="male">
                                      <span className={s.tierGenderLabel}>{tr('Nam', 'Men')}</span>
                                      {mixedTierSplit.male.map((tier) => (
                                        <button
                                          key={tier}
                                          type="button"
                                          className={s.tierChipBtn}
                                          data-gender="male"
                                          aria-pressed={player.pairingTier === tier}
                                          aria-label={presetConfig.shortLabels[tier] || tier}
                                          disabled={hasDrawMatches || Boolean(busyAction)}
                                          onClick={() =>
                                            void handleAssignTier(
                                              player.id,
                                              player.pairingTier === tier ? null : tier
                                            )
                                          }
                                        >
                                          {tier.slice(1)}
                                        </button>
                                      ))}
                                    </div>

                                    <div className={s.tierGenderTrack} data-gender="female">
                                      <span className={s.tierGenderLabel}>{tr('Nữ', 'Women')}</span>
                                      {mixedTierSplit.female.map((tier) => (
                                        <button
                                          key={tier}
                                          type="button"
                                          className={s.tierChipBtn}
                                          data-gender="female"
                                          aria-pressed={player.pairingTier === tier}
                                          aria-label={presetConfig.shortLabels[tier] || tier}
                                          disabled={hasDrawMatches || Boolean(busyAction)}
                                          onClick={() =>
                                            void handleAssignTier(
                                              player.id,
                                              player.pairingTier === tier ? null : tier
                                            )
                                          }
                                        >
                                          {tier.slice(1)}
                                        </button>
                                      ))}
                                    </div>
                                  </>
                                )}
                              </div>
                            ) : (
                              <div
                                className={s.tierBtnGroup}
                                role="group"
                                aria-label={tr(
                                  `Chọn giỏ trình cho ${player.name}`,
                                  `Select tier for ${player.name}`
                                )}
                              >
                                {presetConfig.tiers.map((tier) => (
                                  <button
                                    key={tier}
                                    type="button"
                                    className={s.tierChipBtn}
                                    aria-pressed={player.pairingTier === tier}
                                    disabled={hasDrawMatches || Boolean(busyAction)}
                                    onClick={() =>
                                      void handleAssignTier(
                                        player.id,
                                        player.pairingTier === tier ? null : tier
                                      )
                                    }
                                  >
                                    {presetConfig.shortLabels[tier] || tier}
                                  </button>
                                ))}
                              </div>
                            )}

                            <div className={s.quietActions}>
                              <button
                                type="button"
                                className={s.quietPinBtn}
                                data-active={isPinned || isPinStarter ? 'true' : undefined}
                                data-compact={pinShowLabel ? 'false' : 'true'}
                                aria-label={
                                  isPinned
                                    ? tr(`Bỏ ghép cứng ${player.name}`, `Unpin ${player.name}`)
                                    : tr(`Ghép cứng ${player.name}`, `Pin ${player.name}`)
                                }
                                title={
                                  isPinned
                                    ? tr('Bỏ ghép cứng', 'Unpin pair')
                                    : tr('Ghép cứng', 'Pin pair')
                                }
                                disabled={hasDrawMatches || Boolean(busyAction)}
                                onClick={() => handlePinAction(player.id)}
                              >
                                <Pin size={14} />
                                {pinShowLabel && (
                                  <span>
                                    {isPinned
                                      ? tr('Đã khóa', 'Pinned')
                                      : isPinStarter
                                        ? tr('Đang chọn…', 'Selected')
                                        : tr('Ghép', 'Pair')}
                                  </span>
                                )}
                              </button>
                              {onEditRegistration && (
                                <button
                                  type="button"
                                  className={s.quietIconBtn}
                                  aria-label={tr(`Sửa ${player.name}`, `Edit ${player.name}`)}
                                  title={tr('Sửa thông tin VĐV', 'Edit player')}
                                  disabled={Boolean(busyAction)}
                                  onClick={() => onEditRegistration(player.id)}
                                >
                                  <Pencil size={14} />
                                </button>
                              )}
                              {onDeleteRegistration && (
                                <button
                                  type="button"
                                  className={s.quietDeleteBtn}
                                  aria-label={tr(`Xóa ${player.name}`, `Delete ${player.name}`)}
                                  title={tr('Xóa VĐV', 'Delete player')}
                                  disabled={hasDrawMatches || Boolean(busyAction)}
                                  onClick={() => onDeleteRegistration(player.id)}
                                >
                                  <Trash2 size={14} />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className={s.mirrorBandsStack}>
                  {balance.rules.map((rule) => {
                    const leftLabel = presetConfig.shortLabels[rule.leftTier] || rule.leftTier;
                    const rightLabel = presetConfig.shortLabels[rule.rightTier] || rule.rightTier;
                    const leftPlayers = potPlayersByTier.get(rule.leftTier) ?? [];
                    const rightPlayers = rule.selfPair
                      ? []
                      : (potPlayersByTier.get(rule.rightTier) ?? []);
                    const totalInSearch = leftPlayers.length + rightPlayers.length;
                    const isEmptyBand =
                      rule.leftCount === 0 && (rule.selfPair || rule.rightCount === 0);

                    if (search.trim() && totalInSearch === 0) {
                      return null;
                    }

                    const statusText =
                      rule.surplusSide === 'balanced'
                        ? tr(
                            `Đã cân bằng · ${rule.possibleStrictPairs} đôi`,
                            `Balanced · ${rule.possibleStrictPairs} pairs`
                          )
                        : rule.surplusSide === 'odd'
                          ? tr(
                              `Lẻ 1 VĐV giỏ ${leftLabel} (${rule.possibleStrictPairs} đôi)`,
                              `Odd 1 player in ${leftLabel}`
                            )
                          : rule.surplusSide === 'left'
                            ? tr(
                                `Lệch ${rule.imbalance} (dư ${leftLabel} / thiếu ${rightLabel})`,
                                `Short ${rule.imbalance} in ${rightLabel}`
                              )
                            : tr(
                                `Lệch ${rule.imbalance} (dư ${rightLabel} / thiếu ${leftLabel})`,
                                `Short ${rule.imbalance} in ${leftLabel}`
                              );

                    if (!search.trim() && isEmptyBand) {
                      return (
                        <div
                          key={`${rule.leftTier}-${rule.rightTier}`}
                          className={s.mirrorBandCollapsed}
                        >
                          <div className={s.pairingRulePair}>
                            <Scale size={14} />
                            <span>
                              {rule.selfPair
                                ? `${leftLabel} ↔ ${leftLabel}`
                                : `${leftLabel} ↔ ${rightLabel}`}
                            </span>
                          </div>
                          <small className={s.tabularCopy}>{tr('0 VĐV', '0 players')}</small>
                        </div>
                      );
                    }

                    const renderPotColumn = (
                      tierCode: TierCode,
                      label: string,
                      playersList: PairingCandidate[]
                    ) => {
                      const colGender = tierCode.startsWith('M')
                        ? 'male'
                        : tierCode.startsWith('F')
                          ? 'female'
                          : 'neutral';
                      return (
                        <div className={s.potColumn} data-gender={colGender}>
                          <div className={s.potColumnHead} data-gender={colGender}>
                            <strong>{label}</strong>
                            <b className={s.tabularCopy}>{playersList.length}</b>
                          </div>

                          {playersList.length === 0 ? (
                            <p className={s.potEmptyCol}>
                              {tr(`Chưa có VĐV ở giỏ ${label}`, `No players in ${label}`)}
                            </p>
                          ) : (
                            <div
                              className={
                                rule.selfPair
                                  ? `${s.potPlayerList} ${s.potSingleGrid}`
                                  : s.potPlayerList
                              }
                            >
                              {playersList.map((player, idx) => {
                                const isPinned = pinnedIdSet.has(player.id);
                                const isPinStarter = pinStarterId === player.id;
                                const pinShowLabel =
                                  isPinned || isPinStarter || Boolean(pinStarterId);
                                const isFemale = Boolean(player.pairingTier?.startsWith('F'));
                                const sameGenderTiers = mixedTierSplit
                                  ? isFemale
                                    ? mixedTierSplit.female
                                    : mixedTierSplit.male
                                  : presetConfig.tiers;
                                const flippedTierCandidate = `${isFemale ? 'M' : 'F'}${player.pairingTier?.slice(1) || 'A'}`;
                                const flippedTier = (
                                  mixedTierSplit
                                    ? validTiersSet.has(flippedTierCandidate as TierCode)
                                      ? flippedTierCandidate
                                      : isFemale
                                        ? mixedTierSplit.male[0]
                                        : mixedTierSplit.female[0]
                                    : null
                                ) as TierCode | null;

                                return (
                                  <div
                                    key={player.id}
                                    className={s.potPlayerRow}
                                    data-pinned={isPinned ? 'true' : undefined}
                                  >
                                    <span className={s.potIndex}>{idx + 1}</span>
                                    <div className={s.tierPlayerInfo}>
                                      <strong>{player.name}</strong>
                                      <small>{player.club || tr('Tự do', 'Independent')}</small>
                                    </div>

                                    <div className={s.potRowControls}>
                                      <div
                                        className={s.potMiniTiers}
                                        role="group"
                                        aria-label={tr(
                                          `Chọn giỏ trình cho ${player.name}`,
                                          `Select tier for ${player.name}`
                                        )}
                                      >
                                        {mixedTierSplit && activePreset === 'xd_gender' ? (
                                          <>
                                            <button
                                              type="button"
                                              className={s.potMiniTierBtn}
                                              data-gender="male"
                                              aria-pressed={player.pairingTier === 'M'}
                                              aria-label={tr('Nam', 'Men')}
                                              disabled={hasDrawMatches || Boolean(busyAction)}
                                              onClick={() =>
                                                void handleAssignTier(
                                                  player.id,
                                                  player.pairingTier === 'M' ? null : 'M'
                                                )
                                              }
                                            >
                                              {tr('Nam', 'Men')}
                                            </button>
                                            <button
                                              type="button"
                                              className={s.potMiniTierBtn}
                                              data-gender="female"
                                              aria-pressed={player.pairingTier === 'F'}
                                              aria-label={tr('Nữ', 'Women')}
                                              disabled={hasDrawMatches || Boolean(busyAction)}
                                              onClick={() =>
                                                void handleAssignTier(
                                                  player.id,
                                                  player.pairingTier === 'F' ? null : 'F'
                                                )
                                              }
                                            >
                                              {tr('Nữ', 'Women')}
                                            </button>
                                          </>
                                        ) : mixedTierSplit ? (
                                          <>
                                            {sameGenderTiers.map((tier) => (
                                              <button
                                                key={tier}
                                                type="button"
                                                className={s.potMiniTierBtn}
                                                data-gender={isFemale ? 'female' : 'male'}
                                                aria-pressed={player.pairingTier === tier}
                                                aria-label={presetConfig.shortLabels[tier] || tier}
                                                disabled={hasDrawMatches || Boolean(busyAction)}
                                                onClick={() =>
                                                  void handleAssignTier(
                                                    player.id,
                                                    player.pairingTier === tier ? null : tier
                                                  )
                                                }
                                              >
                                                {tier.slice(1)}
                                              </button>
                                            ))}
                                            {flippedTier && (
                                              <button
                                                type="button"
                                                className={s.potGenderFlipBtn}
                                                aria-label={
                                                  isFemale
                                                    ? tr(
                                                        `Chuyển ${player.name} sang Nam`,
                                                        `Switch ${player.name} to Men`
                                                      )
                                                    : tr(
                                                        `Chuyển ${player.name} sang Nữ`,
                                                        `Switch ${player.name} to Women`
                                                      )
                                                }
                                                title={
                                                  isFemale
                                                    ? tr('Chuyển sang Nam', 'Switch to Men')
                                                    : tr('Chuyển sang Nữ', 'Switch to Women')
                                                }
                                                disabled={hasDrawMatches || Boolean(busyAction)}
                                                onClick={() =>
                                                  void handleAssignTier(player.id, flippedTier)
                                                }
                                              >
                                                <ArrowLeftRight size={11} />
                                                <span>
                                                  {isFemale ? tr('Nam', 'Men') : tr('Nữ', 'Women')}
                                                </span>
                                              </button>
                                            )}
                                          </>
                                        ) : (
                                          presetConfig.tiers.map((tier) => (
                                            <button
                                              key={tier}
                                              type="button"
                                              className={s.potMiniTierBtn}
                                              aria-pressed={player.pairingTier === tier}
                                              aria-label={presetConfig.shortLabels[tier] || tier}
                                              disabled={hasDrawMatches || Boolean(busyAction)}
                                              onClick={() =>
                                                void handleAssignTier(
                                                  player.id,
                                                  player.pairingTier === tier ? null : tier
                                                )
                                              }
                                            >
                                              {presetConfig.shortLabels[tier] || tier}
                                            </button>
                                          ))
                                        )}
                                      </div>

                                      <div className={s.quietActions}>
                                        <button
                                          type="button"
                                          className={s.quietPinBtn}
                                          data-active={
                                            isPinned || isPinStarter ? 'true' : undefined
                                          }
                                          data-compact={pinShowLabel ? 'false' : 'true'}
                                          aria-label={
                                            isPinned
                                              ? tr(
                                                  `Bỏ ghép cứng ${player.name}`,
                                                  `Unpin ${player.name}`
                                                )
                                              : tr(`Ghép cứng ${player.name}`, `Pin ${player.name}`)
                                          }
                                          title={
                                            isPinned
                                              ? tr('Bỏ ghép cứng', 'Unpin pair')
                                              : tr('Ghép cứng', 'Pin pair')
                                          }
                                          disabled={hasDrawMatches || Boolean(busyAction)}
                                          onClick={() => handlePinAction(player.id)}
                                        >
                                          <Pin size={13} />
                                          {pinShowLabel && (
                                            <span>
                                              {isPinned
                                                ? tr('Đã khóa', 'Pinned')
                                                : isPinStarter
                                                  ? tr('Chọn…', 'Picking')
                                                  : tr('Ghép', 'Pair')}
                                            </span>
                                          )}
                                        </button>
                                        {onEditRegistration && (
                                          <button
                                            type="button"
                                            className={s.quietIconBtn}
                                            aria-label={tr(
                                              `Sửa ${player.name}`,
                                              `Edit ${player.name}`
                                            )}
                                            title={tr('Sửa thông tin VĐV', 'Edit player')}
                                            disabled={Boolean(busyAction)}
                                            onClick={() => onEditRegistration(player.id)}
                                          >
                                            <Pencil size={13} />
                                          </button>
                                        )}
                                        {onDeleteRegistration && (
                                          <button
                                            type="button"
                                            className={s.quietDeleteBtn}
                                            aria-label={tr(
                                              `Xóa ${player.name}`,
                                              `Delete ${player.name}`
                                            )}
                                            title={tr('Xóa VĐV', 'Delete player')}
                                            disabled={hasDrawMatches || Boolean(busyAction)}
                                            onClick={() => onDeleteRegistration(player.id)}
                                          >
                                            <Trash2 size={13} />
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    };

                    return (
                      <div
                        key={`${rule.leftTier}-${rule.rightTier}`}
                        className={s.mirrorBand}
                        data-balanced={rule.surplusSide === 'balanced' ? 'true' : 'false'}
                      >
                        <div className={s.mirrorBandHead}>
                          <div className={s.pairingRulePair}>
                            <Scale size={15} />
                            <strong>
                              {rule.selfPair
                                ? `${leftLabel} ↔ ${leftLabel}`
                                : `${leftLabel} ↔ ${rightLabel}`}
                            </strong>
                            <span className={s.mirrorBandCount}>
                              {rule.selfPair
                                ? `${rule.leftCount} VĐV`
                                : `${rule.leftCount} ${leftLabel} · ${rule.rightCount} ${rightLabel}`}
                            </span>
                          </div>
                          <span
                            className={
                              rule.surplusSide === 'balanced'
                                ? s.pairingBalanceOk
                                : s.pairingBalanceWarn
                            }
                          >
                            {statusText}
                          </span>
                        </div>

                        {rule.selfPair ? (
                          renderPotColumn(rule.leftTier, leftLabel, leftPlayers)
                        ) : (
                          <div className={s.mirrorColumns}>
                            {renderPotColumn(rule.leftTier, leftLabel, leftPlayers)}
                            {renderPotColumn(rule.rightTier, rightLabel, rightPlayers)}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className={s.tierListSections}>
                {(
                  groupedListCandidates ?? [
                    {
                      key: 'all-alpha',
                      label: '',
                      gender: 'neutral' as const,
                      items: filteredCandidates,
                    },
                  ]
                ).map((group) => (
                  <div key={group.key} className={s.tierListGroup}>
                    {group.label && (
                      <div className={s.listGroupDivider} data-gender={group.gender}>
                        <strong>{group.label}</strong>
                        <span className={s.tabularCopy}>
                          {group.items.length} {tr('VĐV', 'players')}
                        </span>
                      </div>
                    )}
                    <div className={s.tierRosterList}>
                      {group.items.map((player) => {
                        const isPinned = pinnedIdSet.has(player.id);
                        const isPinStarter = pinStarterId === player.id;
                        const pinShowLabel = isPinned || isPinStarter || Boolean(pinStarterId);
                        const hasMaleTier = Boolean(player.pairingTier?.startsWith('M'));
                        const hasFemaleTier = Boolean(player.pairingTier?.startsWith('F'));
                        return (
                          <div
                            key={player.id}
                            className={s.tierRosterRow}
                            data-pinned={isPinned ? 'true' : undefined}
                          >
                            <div className={s.tierPlayerInfo}>
                              <strong>{player.name}</strong>
                              <small>{player.club || tr('Tự do', 'Independent')}</small>
                            </div>

                            {mixedTierSplit ? (
                              <div
                                className={s.tierMixedGroups}
                                role="group"
                                aria-label={tr(
                                  `Chọn giỏ trình cho ${player.name}`,
                                  `Select tier for ${player.name}`
                                )}
                              >
                                {activePreset === 'xd_gender' ? (
                                  <>
                                    <button
                                      type="button"
                                      className={s.tierChipBtn}
                                      data-gender="male"
                                      aria-pressed={player.pairingTier === 'M'}
                                      aria-label={tr('Nam', 'Men')}
                                      disabled={hasDrawMatches || Boolean(busyAction)}
                                      onClick={() =>
                                        void handleAssignTier(
                                          player.id,
                                          player.pairingTier === 'M' ? null : 'M'
                                        )
                                      }
                                    >
                                      {tr('Nam', 'Men')}
                                    </button>
                                    <button
                                      type="button"
                                      className={s.tierChipBtn}
                                      data-gender="female"
                                      aria-pressed={player.pairingTier === 'F'}
                                      aria-label={tr('Nữ', 'Women')}
                                      disabled={hasDrawMatches || Boolean(busyAction)}
                                      onClick={() =>
                                        void handleAssignTier(
                                          player.id,
                                          player.pairingTier === 'F' ? null : 'F'
                                        )
                                      }
                                    >
                                      {tr('Nữ', 'Women')}
                                    </button>
                                  </>
                                ) : (
                                  <>
                                    <div
                                      className={s.tierGenderTrack}
                                      data-gender="male"
                                      data-active={hasMaleTier ? 'true' : undefined}
                                      data-dimmed={hasFemaleTier ? 'true' : undefined}
                                    >
                                      <span className={s.tierGenderLabel}>{tr('Nam', 'Men')}</span>
                                      {mixedTierSplit.male.map((tier) => (
                                        <button
                                          key={tier}
                                          type="button"
                                          className={s.tierChipBtn}
                                          data-gender="male"
                                          aria-pressed={player.pairingTier === tier}
                                          aria-label={presetConfig.shortLabels[tier] || tier}
                                          disabled={hasDrawMatches || Boolean(busyAction)}
                                          onClick={() =>
                                            void handleAssignTier(
                                              player.id,
                                              player.pairingTier === tier ? null : tier
                                            )
                                          }
                                        >
                                          {tier.slice(1)}
                                        </button>
                                      ))}
                                    </div>

                                    <div
                                      className={s.tierGenderTrack}
                                      data-gender="female"
                                      data-active={hasFemaleTier ? 'true' : undefined}
                                      data-dimmed={hasMaleTier ? 'true' : undefined}
                                    >
                                      <span className={s.tierGenderLabel}>{tr('Nữ', 'Women')}</span>
                                      {mixedTierSplit.female.map((tier) => (
                                        <button
                                          key={tier}
                                          type="button"
                                          className={s.tierChipBtn}
                                          data-gender="female"
                                          aria-pressed={player.pairingTier === tier}
                                          aria-label={presetConfig.shortLabels[tier] || tier}
                                          disabled={hasDrawMatches || Boolean(busyAction)}
                                          onClick={() =>
                                            void handleAssignTier(
                                              player.id,
                                              player.pairingTier === tier ? null : tier
                                            )
                                          }
                                        >
                                          {tier.slice(1)}
                                        </button>
                                      ))}
                                    </div>
                                  </>
                                )}
                              </div>
                            ) : (
                              <div
                                className={s.tierBtnGroup}
                                role="group"
                                aria-label={tr(
                                  `Chọn giỏ trình cho ${player.name}`,
                                  `Select tier for ${player.name}`
                                )}
                              >
                                {presetConfig.tiers.map((tier) => (
                                  <button
                                    key={tier}
                                    type="button"
                                    className={s.tierChipBtn}
                                    aria-pressed={player.pairingTier === tier}
                                    disabled={hasDrawMatches || Boolean(busyAction)}
                                    onClick={() =>
                                      void handleAssignTier(
                                        player.id,
                                        player.pairingTier === tier ? null : tier
                                      )
                                    }
                                  >
                                    {presetConfig.shortLabels[tier] || tier}
                                  </button>
                                ))}
                              </div>
                            )}

                            <div className={s.quietActions}>
                              <button
                                type="button"
                                className={s.quietPinBtn}
                                data-active={isPinned || isPinStarter ? 'true' : undefined}
                                data-compact={pinShowLabel ? 'false' : 'true'}
                                aria-label={
                                  isPinned
                                    ? tr(`Bỏ ghép cứng ${player.name}`, `Unpin ${player.name}`)
                                    : tr(`Ghép cứng ${player.name}`, `Pin ${player.name}`)
                                }
                                title={
                                  isPinned
                                    ? tr('Bỏ ghép cứng', 'Unpin pair')
                                    : tr('Ghép cứng', 'Pin pair')
                                }
                                disabled={hasDrawMatches || Boolean(busyAction)}
                                onClick={() => handlePinAction(player.id)}
                              >
                                <Pin size={14} />
                                {pinShowLabel && (
                                  <span>
                                    {isPinned
                                      ? tr('Đã khóa', 'Pinned')
                                      : isPinStarter
                                        ? tr('Đang chọn…', 'Selected')
                                        : tr('Ghép', 'Pair')}
                                  </span>
                                )}
                              </button>
                              {onEditRegistration && (
                                <button
                                  type="button"
                                  className={s.quietIconBtn}
                                  aria-label={tr(`Sửa ${player.name}`, `Edit ${player.name}`)}
                                  title={tr('Sửa thông tin VĐV', 'Edit player')}
                                  disabled={Boolean(busyAction)}
                                  onClick={() => onEditRegistration(player.id)}
                                >
                                  <Pencil size={14} />
                                </button>
                              )}
                              {onDeleteRegistration && (
                                <button
                                  type="button"
                                  className={s.quietDeleteBtn}
                                  aria-label={tr(`Xóa ${player.name}`, `Delete ${player.name}`)}
                                  title={tr('Xóa VĐV', 'Delete player')}
                                  disabled={hasDrawMatches || Boolean(busyAction)}
                                  onClick={() => onDeleteRegistration(player.id)}
                                >
                                  <Trash2 size={14} />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section
            className={s.pairingCard}
            aria-label={tr('Quay ghép cặp và chốt danh sách đôi', 'Draw pairs and commit entries')}
          >
            <div className={s.pairingSectionHead}>
              <div>
                <h3>{tr('Quay ghép cặp & Chốt danh sách đôi', 'Draw & Commit Pairs')}</h3>
                <p>
                  {tr(
                    'Hệ thống bốc ngẫu nhiên đúng cặp bậc quy ước, hỗ trợ đổi vị trí thủ công trước khi chốt sang bốc thăm bảng đấu.',
                    'Randomly draws balanced pairs according to your tier rules, with 1-click swaps before committing to bracket draw.'
                  )}
                </p>
              </div>
              <div className={s.pairingDrawButtons}>
                <button
                  type="button"
                  className={s.addPrimaryBtn}
                  disabled={hasDrawMatches || Boolean(busyAction) || approvedCandidates.length < 2}
                  onClick={handleRunDraw}
                >
                  <Shuffle />
                  <span>
                    {draft
                      ? tr('Bốc lại ngẫu nhiên', 'Redraw pairs')
                      : tr('Bốc thăm ghép cặp', 'Draw pairs')}
                  </span>
                </button>
              </div>
            </div>

            {draft && (
              <div className={s.draftBox}>
                <div className={s.draftSummary}>
                  <strong>
                    {tr(
                      `Bản xem trước: ${draft.pairs.length} đôi dự kiến`,
                      `Preview: ${draft.pairs.length} drafted pairs`
                    )}
                    {draft.unpaired.length > 0 &&
                      tr(
                        ` · ${draft.unpaired.length} VĐV chưa ghép`,
                        ` · ${draft.unpaired.length} unpaired`
                      )}
                  </strong>
                  <span>
                    {swapSelection
                      ? tr(
                          'Đã chọn 1 vị trí — bấm vào VĐV khác hoặc người chưa ghép để hoán đổi.',
                          'Slot selected — click another player or unpaired athlete to swap.'
                        )
                      : tr(
                          'Bấm vào tên bất kỳ VĐV nào để hoán đổi vị trí giữa các cặp.',
                          'Click any player card to swap positions between pairs.'
                        )}
                  </span>
                </div>

                {draft.unpaired.length > 0 && (
                  <div className={s.unpairedBox}>
                    <strong>
                      {tr(
                        `Chưa ghép (${draft.unpaired.length} VĐV):`,
                        `Unpaired (${draft.unpaired.length} players):`
                      )}
                    </strong>
                    <div className={s.unpairedList}>
                      {draft.unpaired.map((player) => {
                        const selected =
                          swapSelection?.kind === 'unpaired' &&
                          swapSelection.playerId === player.id;
                        return (
                          <button
                            key={player.id}
                            type="button"
                            className={s.unpairedChip}
                            data-selected={selected ? 'true' : undefined}
                            onClick={() =>
                              handleSlotClick({ kind: 'unpaired', playerId: player.id })
                            }
                          >
                            <ArrowLeftRight size={13} />
                            <span>{player.name}</span>
                            <b>
                              {(player.pairingTier &&
                                presetConfig.shortLabels[player.pairingTier]) ||
                                player.pairingTier ||
                                tr('Chưa gán', 'None')}
                            </b>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {draft.pairs.length === 0 ? (
                  <div className={s.pairingInfoNote}>
                    <AlertCircle size={16} />
                    <span>
                      {tr(
                        'Chưa tạo được cặp nào theo quy tắc giỏ hiện tại. Hãy phân giỏ đủ cặp đối ứng hoặc bật tùy chọn "Cho phép ghép vớt bậc kế cận".',
                        'No strict pairs matched yet. Assign balanced opposing tiers or enable adjacent-tier overflow pairing.'
                      )}
                    </span>
                  </div>
                ) : (
                  <div className={s.draftPairsList}>
                    {draft.pairs.map((pair, idx) => {
                      const sel1 =
                        swapSelection?.kind === 'pair' &&
                        swapSelection.pairIndex === idx &&
                        swapSelection.side === 1;
                      const sel2 =
                        swapSelection?.kind === 'pair' &&
                        swapSelection.pairIndex === idx &&
                        swapSelection.side === 2;

                      return (
                        <div key={pair.id} className={s.draftPairRow}>
                          <span className={s.draftPairIndex}>#{idx + 1}</span>

                          <div className={s.draftSides}>
                            <button
                              type="button"
                              className={s.draftSideBtn}
                              data-selected={sel1 ? 'true' : undefined}
                              onClick={() =>
                                handleSlotClick({ kind: 'pair', pairIndex: idx, side: 1 })
                              }
                            >
                              <b
                                data-gender={
                                  pair.p1.pairingTier?.startsWith('M')
                                    ? 'male'
                                    : pair.p1.pairingTier?.startsWith('F')
                                      ? 'female'
                                      : undefined
                                }
                              >
                                {(pair.p1.pairingTier &&
                                  presetConfig.shortLabels[pair.p1.pairingTier]) ||
                                  pair.p1.pairingTier ||
                                  '?'}
                              </b>
                              <div>
                                <strong>{pair.p1.name}</strong>
                                <small>{pair.p1.club || tr('Tự do', 'Independent')}</small>
                              </div>
                            </button>

                            <span className={s.draftAmp}>/</span>

                            <button
                              type="button"
                              className={s.draftSideBtn}
                              data-selected={sel2 ? 'true' : undefined}
                              onClick={() =>
                                handleSlotClick({ kind: 'pair', pairIndex: idx, side: 2 })
                              }
                            >
                              <b
                                data-gender={
                                  pair.p2.pairingTier?.startsWith('M')
                                    ? 'male'
                                    : pair.p2.pairingTier?.startsWith('F')
                                      ? 'female'
                                      : undefined
                                }
                              >
                                {(pair.p2.pairingTier &&
                                  presetConfig.shortLabels[pair.p2.pairingTier]) ||
                                  pair.p2.pairingTier ||
                                  '?'}
                              </b>
                              <div>
                                <strong>{pair.p2.name}</strong>
                                <small>{pair.p2.club || tr('Tự do', 'Independent')}</small>
                              </div>
                            </button>
                          </div>

                          <div className={s.draftBadges}>
                            <span className={s.draftKindBadge} data-kind={pair.kind}>
                              {pair.kind === 'pinned'
                                ? tr(`Cố định · ${pair.ruleLabel}`, `Pinned · ${pair.ruleLabel}`)
                                : pair.kind === 'overflow'
                                  ? tr(
                                      `Ghép vớt · ${pair.ruleLabel}${
                                        pair.deltaFromTarget !== null && pair.deltaFromTarget !== 0
                                          ? ` (${pair.deltaFromTarget > 0 ? `+${pair.deltaFromTarget}` : pair.deltaFromTarget})`
                                          : ''
                                      }`,
                                      `Overflow · ${pair.ruleLabel}`
                                    )
                                  : tr(
                                      `Chuẩn · ${pair.ruleLabel}${pair.tierSum !== null ? ` (Bậc ${pair.tierSum})` : ''}`,
                                      `Matched · ${pair.ruleLabel}`
                                    )}
                            </span>
                            {pair.edited && (
                              <span className={s.draftNeutralBadge}>
                                {tr('Đã đổi tay', 'Swapped')}
                              </span>
                            )}
                            {pair.sameClub && (
                              <span className={s.draftWarnBadge}>
                                {tr('Cùng CLB', 'Same club')}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {draft.pairs.length > 0 && (
                  <div className={s.manualFooter}>
                    <span className={s.manualHint}>
                      {committedEntries.length > 0
                        ? tr(
                            'Lưu ý: Chốt lại sẽ thay thế các đôi đã chốt trước đó của nội dung này (khi chưa bốc bảng).',
                            'Committing will replace existing paired entries for this event (while bracket is unlocked).'
                          )
                        : tr(
                            'Khi bấm Chốt, toàn bộ cặp đôi trên sẽ được tạo chính thức để sang trang Bốc thăm chia bảng.',
                            'Committing saves these pairs into official tournament entries for the bracket draw.'
                          )}
                    </span>
                    <button
                      type="button"
                      className={s.addPrimaryBtn}
                      disabled={Boolean(busyAction) || hasPendingTierSaves || hasDrawMatches}
                      onClick={() => void handleCommitPairs()}
                    >
                      {busyAction === 'commit' ? (
                        <LoaderCircle className={s.spin} />
                      ) : (
                        <CheckCircle2 />
                      )}
                      <span>
                        {tr(
                          `Chốt ${draft.pairs.length} đôi vào giải`,
                          `Commit ${draft.pairs.length} pairs`
                        )}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>

          <section
            className={s.pairingCard}
            aria-label={tr('Danh sách đôi đã chốt chính thức', 'Committed official pairs')}
          >
            <div className={s.pairingSectionHead}>
              <div>
                <h3>
                  {tr(
                    `Danh sách đôi đã chốt chính thức (${committedEntries.length})`,
                    `Committed Official Pairs (${committedEntries.length})`
                  )}
                </h3>
                <p>
                  {committedEntries.length > 0
                    ? tr(
                        'Các đôi này đã sẵn sàng trong danh sách thi đấu của trang Bốc thăm chia bảng.',
                        'These pairs are active in the tournament roster for group & bracket draw.'
                      )
                    : tr(
                        'Chưa chốt cặp nào cho nội dung này. Sau khi quay ghép cặp ở trên, bấm Chốt để lưu danh sách đôi.',
                        'No pairs committed yet. Draw pairs above and commit to publish them to the draw page.'
                      )}
                </p>
              </div>
              <div className={s.pairingDrawButtons}>
                {!preview && (
                  <button
                    type="button"
                    className={s.refreshBtn}
                    disabled={loadingCommitted}
                    onClick={() => void fetchCommitted()}
                  >
                    <RefreshCw />
                    <span>{tr('Tải lại', 'Reload')}</span>
                  </button>
                )}
                {committedEntries.length > 0 && !hasDrawMatches && (
                  <button
                    type="button"
                    className={base.outline}
                    disabled={Boolean(busyAction)}
                    onClick={() => void handleResetCommitted()}
                  >
                    {busyAction === 'reset' ? (
                      <LoaderCircle className={s.spin} />
                    ) : (
                      <LockOpen size={16} />
                    )}
                    <span>{tr('Mở khóa để ghép lại', 'Unlock & re-pair')}</span>
                  </button>
                )}
                {committedEntries.length > 0 && (
                  <Link
                    href={`${drawUrl}?event=${encodeURIComponent(selectedEvent?.id || '')}`}
                    className={s.addPrimaryBtn}
                  >
                    <span>{tr('Sang Bốc thăm chia bảng', 'Go to bracket draw')}</span>
                    <ArrowRight />
                  </Link>
                )}
              </div>
            </div>

            {committedEntries.length > 0 && (
              <div className={s.committedGrid}>
                {committedEntries.map((entry, idx) => (
                  <div key={entry.id} className={s.committedCard}>
                    <span className={s.committedNum}>#{idx + 1}</span>
                    <div>
                      <strong>{entry.name}</strong>
                      <small>{entry.club || tr('Tự do', 'Independent')}</small>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
