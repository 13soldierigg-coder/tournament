'use client';

import { useState, useEffect } from 'react';
import { useSearchParams } from 'next/navigation';
import { useAuth } from '@/lib/context/AuthContext';
import { useLanguage } from '@/i18n';
import {
  createTournamentWithEvents,
  updateTournamentWithEvents,
  getTournamentBySlug,
  CreateTournamentInput,
  CreateTournamentEventInput,
  CreateTournamentResult,
} from '@/lib/services/tournamentService';
import {
  SCORING_PRESETS,
  inferScoringPreset,
  normalizeStageConfig,
  GroupAdvancementRule,
} from '@/engine';
import { SUPPORTED_BANKS } from '@/data/mockTournaments';
import {
  buildVnDeadlineIso,
  extractVnDeadlineParts,
  isValidTime24,
  shiftIsoDate,
} from '@/lib/vnDateTime';
import { EventFormState, TournamentWizardState } from '@/components/tournaments/wizard/types';

function dateInVietnam(daysAhead = 0) {
  return new Date(Date.now() + (daysAhead * 24 + 7) * 3600000).toISOString().slice(0, 10);
}

/** Splits multiline regulation input into clean numbered clauses without duplicate prefixes. */
export function parseRegulationLines(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:[-•*]|\d+[.)])\s*/, '').trim())
    .filter(Boolean);
}

export function useTournamentWizard(): TournamentWizardState {
  const { locale } = useLanguage();
  const isEn = locale === 'en';

  const searchParams = useSearchParams();
  const editSlug = searchParams.get('edit') || searchParams.get('id');
  const isEditMode = Boolean(editSlug);

  const { user } = useAuth();
  const [isLoadingExisting, setIsLoadingExisting] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [currentStep, setCurrentStep] = useState<1 | 2 | 3 | 4>(1);

  // Step 1: General Info
  const [tournamentName, setTournamentName] = useState('Giải Cầu Lông Mở Rộng');
  const [organizer, setOrganizer] = useState(user?.clubName || 'Liên Đoàn Cầu Lông & Ban Tổ Chức');
  const [venue, setVenue] = useState('Nhà Thi Đấu Thể Thao Cầu Giấy');
  const [startDate, setStartDateState] = useState(() => dateInVietnam(14));
  const [endDate, setEndDate] = useState(() => dateInVietnam(15));
  const [registrationDeadlineDate, setRegistrationDeadlineDateState] = useState(() =>
    dateInVietnam(13)
  );
  const [registrationDeadlineTime, setRegistrationDeadlineTime] = useState('23:59');
  const [deadlineTouched, setDeadlineTouched] = useState(false);

  const setStartDate = (next: string) => {
    setStartDateState(next);
    if (!isEditMode && !deadlineTouched && /^\d{4}-\d{2}-\d{2}$/.test(next)) {
      const prevDay = shiftIsoDate(next, -1);
      const today = dateInVietnam(0);
      setRegistrationDeadlineDateState(prevDay < today ? next : prevDay);
    }
  };

  const setRegistrationDeadlineDate = (val: string) => {
    setDeadlineTouched(true);
    setRegistrationDeadlineDateState(val);
  };
  const [courtsCount, setCourtsCount] = useState(4);
  const [description, setDescription] = useState(
    'Giải đấu phong trào và bán chuyên quy mô toàn quốc.'
  );
  const [regulationsText, setRegulationsText] = useState(
    [
      'Áp dụng luật thi đấu cầu lông hiện hành của BWF.',
      'Vận động viên có mặt trước giờ thi đấu 20 phút để điểm danh và khởi động.',
      'Trang phục thể thao lịch sự, mang giày đế không để lại vết trên mặt sân.',
    ].join('\n')
  );
  const [bannerUrl, setBannerUrl] = useState('');

  // Step 1: Contact & Prize Info
  const [totalPrizePool, setTotalPrizePool] = useState<number>(0);
  const [contactPhone, setContactPhone] = useState(user?.phoneNumber || '0912 345 678');
  const [contactEmail, setContactEmail] = useState(user?.email || '');
  const [prizeFirst, setPrizeFirst] = useState('Cúp + Huy chương Vàng');
  const [prizeSecond, setPrizeSecond] = useState('Huy chương Bạc');
  const [prizeThird, setPrizeThird] = useState('Huy chương Đồng');

  // Step 1: Bank Account Settings for VietQR
  const [bankId, setBankId] = useState('MB');
  const [accountNumber, setAccountNumber] = useState('');
  const [accountHolder, setAccountHolder] = useState('');
  const [branch, setBranch] = useState('');

  // Step 2, 3, 4: Events Configuration
  const [events, setEvents] = useState<EventFormState[]>([
    {
      id: 'e-1',
      name: 'Đôi Nam Phong Trào Hạng B',
      eventType: 'md',
      format: 'group_knockout',
      groupCount: 4,
      advancingPerGroup: 2,
      advancementRule: 'best_runner_ups',
      knockoutMapping: 'cross_p1',
      scoringPreset: 'bwf_standard_21_30',
      groupScoringPreset: 'sudden_death_31',
      groupGamesPerMatch: 1,
      groupPointsPerGame: 31,
      groupMaxCapPoints: 31,
      groupIsSuddenDeath: true,
      gamesPerMatch: 3,
      pointsPerGame: 21,
      maxCapPoints: 30,
      isSuddenDeath: false,
      separateClubsR1: true,
      separateClubsGroups: true,
      bwfSeeding: true,
      entryFee: 500000,
    },
    {
      id: 'e-2',
      name: 'Đơn Nam Mở Rộng',
      eventType: 'ms',
      format: 'knockout',
      groupCount: 2,
      advancingPerGroup: 2,
      advancementRule: 'best_runner_ups',
      knockoutMapping: 'cross_p1',
      scoringPreset: 'bwf_standard_21_30',
      groupScoringPreset: 'bwf_standard_21_30',
      groupGamesPerMatch: 3,
      groupPointsPerGame: 21,
      groupMaxCapPoints: 30,
      groupIsSuddenDeath: false,
      gamesPerMatch: 3,
      pointsPerGame: 21,
      maxCapPoints: 30,
      isSuddenDeath: false,
      separateClubsR1: true,
      separateClubsGroups: true,
      bwfSeeding: true,
      entryFee: 300000,
    },
  ]);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitResult, setSubmitResult] = useState<CreateTournamentResult | null>(null);

  useEffect(() => {
    if (!editSlug) return;

    let isMounted = true;
    async function loadExisting() {
      setIsLoadingExisting(true);
      setLoadError(null);
      try {
        const tour = await getTournamentBySlug(editSlug as string);
        if (!isMounted) return;
        if (!tour) {
          setLoadError(isEn ? 'Tournament not found' : 'Không tìm thấy giải đấu cần điều chỉnh');
          return;
        }

        setTournamentName(tour.nameVi || tour.nameEn || '');
        setOrganizer(tour.organizerVi || tour.organizerEn || '');
        setVenue(tour.venueVi || tour.venueEn || '');
        if (tour.startDate) setStartDateState(tour.startDate);
        if (tour.endDate) setEndDate(tour.endDate);
        const deadlineParts = extractVnDeadlineParts(
          tour.registrationDeadline,
          tour.startDate || startDate
        );
        setRegistrationDeadlineDateState(deadlineParts.date);
        setRegistrationDeadlineTime(deadlineParts.time);
        if (tour.courtsCount) setCourtsCount(tour.courtsCount);
        if (tour.descriptionVi || tour.descriptionEn) {
          setDescription(tour.descriptionVi || tour.descriptionEn);
        }
        setRegulationsText((tour.regulationsVi ?? []).join('\n'));
        setBannerUrl(tour.bannerUrl || '');
        if (typeof tour.totalPrizePool === 'number') {
          setTotalPrizePool(tour.totalPrizePool);
        }
        if (tour.contactPhone) setContactPhone(tour.contactPhone);
        if (tour.contactEmail) setContactEmail(tour.contactEmail);

        if (tour.prizeStructure && tour.prizeStructure.length > 0) {
          setPrizeFirst(tour.prizeStructure[0]?.rewardVi || tour.prizeStructure[0]?.rewardEn || '');
          setPrizeSecond(
            tour.prizeStructure[1]?.rewardVi || tour.prizeStructure[1]?.rewardEn || ''
          );
          setPrizeThird(tour.prizeStructure[2]?.rewardVi || tour.prizeStructure[2]?.rewardEn || '');
        }

        if (tour.bankAccount) {
          setBankId(tour.bankAccount.bankId || 'MB');
          setAccountNumber(tour.bankAccount.accountNumber || '');
          setAccountHolder(tour.bankAccount.accountHolder || '');
          setBranch(tour.bankAccount.branch || '');
        }

        if (tour.events && tour.events.length > 0) {
          setEvents(
            tour.events.map((ev, idx) => {
              const savedFmt =
                ev.format ||
                (ev.eventType === 'ms' || ev.eventType === 'ws' ? 'knockout' : 'group_knockout');
              const savedGrpCount = ev.groupCount || 4;
              const savedAdvPerGrp = ev.advancingPerGroup || 2;
              const savedAdvRule =
                (ev.advancementRule as GroupAdvancementRule) || 'best_runner_ups';
              const savedKoMap = (ev.knockoutMapping as any) || 'cross_p1';
              const grpScoring = ev.stageConfigs?.group;
              const koScoring = ev.stageConfigs?.knockout;
              const normGrp = normalizeStageConfig(grpScoring, SCORING_PRESETS.sudden_death_31);
              const primaryRaw = savedFmt === 'round_robin' ? (grpScoring ?? koScoring) : koScoring;
              const normKo = normalizeStageConfig(primaryRaw, SCORING_PRESETS.bwf_standard_21_30);
              const drawRules = ev.drawRules || {};
              const hasCustom = Boolean(ev.prizeStructure && ev.prizeStructure.length > 0);
              const p1 = hasCustom ? ev.prizeStructure![0]?.rewardVi || '' : '';
              const p2 = hasCustom ? ev.prizeStructure![1]?.rewardVi || '' : '';
              const p3 = hasCustom ? ev.prizeStructure![2]?.rewardVi || '' : '';

              return {
                id: ev.id || `e-${idx + 1}`,
                name: ev.nameVi || ev.nameEn || `Nội dung ${idx + 1}`,
                eventType: ev.eventType || 'md',
                format: savedFmt,
                maxEntries: ev.maxEntries || 16,
                pairingMode:
                  ev.pairingMode ||
                  ((ev.stageConfigs as Record<string, unknown> | undefined)?.pairing_mode as
                    'fixed_pair' | 'draw_tiered' | undefined) ||
                  'fixed_pair',
                pairingPreset:
                  ev.pairingPreset ||
                  ((ev.stageConfigs as Record<string, unknown> | undefined)?.pairing_preset as
                    string | undefined),
                groupCount: savedGrpCount,
                advancingPerGroup: savedAdvPerGrp,
                advancementRule: savedAdvRule,
                knockoutMapping: savedKoMap,
                scoringPreset: inferScoringPreset(primaryRaw, 'bwf_standard_21_30'),
                groupScoringPreset: inferScoringPreset(grpScoring, 'sudden_death_31'),
                groupGamesPerMatch: normGrp.gamesPerMatch,
                groupPointsPerGame: normGrp.pointsPerGame,
                groupMaxCapPoints: normGrp.maxCapPoints ?? normGrp.pointsPerGame,
                groupIsSuddenDeath: normGrp.isSuddenDeath,
                gamesPerMatch: normKo.gamesPerMatch,
                pointsPerGame: normKo.pointsPerGame,
                maxCapPoints: normKo.maxCapPoints ?? 30,
                isSuddenDeath: normKo.isSuddenDeath,
                separateClubsR1: drawRules.separateClubsInKnockoutRound1 ?? true,
                separateClubsGroups: drawRules.separateClubsInGroups ?? true,
                bwfSeeding: drawRules.bwfSeedPlacement ?? true,
                entryFee: ev.entryFee ?? 500000,
                hasCustomPrizes: hasCustom,
                prizeFirst: p1,
                prizeSecond: p2,
                prizeThird: p3,
              };
            })
          );
        }
      } catch (err: any) {
        if (isMounted) {
          setLoadError(err?.message || 'Lỗi tải thông tin giải đấu');
        }
      } finally {
        if (isMounted) {
          setIsLoadingExisting(false);
        }
      }
    }

    loadExisting();
    return () => {
      isMounted = false;
    };
  }, [editSlug, isEn]);

  const addEvent = () => {
    const newId = `e-${Date.now()}`;
    const newEvent: EventFormState = {
      id: newId,
      name: `Nội Dung ${events.length + 1}`,
      eventType: 'md',
      format: 'group_knockout',
      groupCount: 4,
      advancingPerGroup: 2,
      knockoutMapping: 'cross_p1',
      scoringPreset: 'bwf_standard_21_30',
      groupScoringPreset: 'short_15_21',
      groupGamesPerMatch: 3,
      groupPointsPerGame: 15,
      groupMaxCapPoints: 21,
      groupIsSuddenDeath: false,
      gamesPerMatch: 3,
      pointsPerGame: 21,
      maxCapPoints: 30,
      isSuddenDeath: false,
      separateClubsR1: true,
      separateClubsGroups: true,
      bwfSeeding: true,
      entryFee: 500000,
      hasCustomPrizes: false,
      prizeFirst: '',
      prizeSecond: '',
      prizeThird: '',
    };
    setEvents([...events, newEvent]);
  };

  const removeEvent = (id: string) => {
    if (events.length <= 1) return;
    setEvents(events.filter((e) => e.id !== id));
  };

  const updateEvent = (id: string, updates: Partial<EventFormState>) => {
    setEvents(
      events.map((e) => {
        if (e.id !== id) return e;
        const updated = { ...e, ...updates };

        // Auto update presets if scoringPreset or groupScoringPreset changed
        if (updates.scoringPreset && updates.scoringPreset !== 'custom') {
          const p = SCORING_PRESETS[updates.scoringPreset];
          updated.gamesPerMatch = p.gamesPerMatch;
          updated.pointsPerGame = p.pointsPerGame;
          updated.maxCapPoints =
            p.maxCapPoints ||
            (p.isSuddenDeath ? p.pointsPerGame : p.pointsPerGame === 15 ? 21 : p.pointsPerGame + 9);
          updated.isSuddenDeath = p.isSuddenDeath;
        }
        if (updates.groupScoringPreset && updates.groupScoringPreset !== 'custom') {
          const gp = SCORING_PRESETS[updates.groupScoringPreset];
          updated.groupGamesPerMatch = gp.gamesPerMatch;
          updated.groupPointsPerGame = gp.pointsPerGame;
          updated.groupMaxCapPoints =
            gp.maxCapPoints ||
            (gp.isSuddenDeath
              ? gp.pointsPerGame
              : gp.pointsPerGame === 15
                ? 21
                : gp.pointsPerGame + 9);
          updated.groupIsSuddenDeath = gp.isSuddenDeath;
        }

        return updated;
      })
    );
  };

  const handleSaveTournament = async () => {
    if (
      !startDate ||
      !endDate ||
      startDate > endDate ||
      (!isEditMode && startDate < dateInVietnam())
    ) {
      setSubmitResult({
        success: false,
        tournamentId: '',
        slug: '',
        eventsCreated: 0,
        message: isEn
          ? 'Check the tournament dates.'
          : 'Kiểm tra ngày thi đấu. Giải mới cần bắt đầu từ hôm nay và kết thúc từ ngày khai mạc trở đi.',
      });
      return;
    }
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(registrationDeadlineDate) ||
      !isValidTime24(registrationDeadlineTime)
    ) {
      setSubmitResult({
        success: false,
        tournamentId: '',
        slug: '',
        eventsCreated: 0,
        message: isEn
          ? 'Please enter a valid registration deadline date (DD/MM/YYYY) and 24-hour time (HH:mm).'
          : 'Kiểm tra lại ngày (DD/MM/YYYY) và giờ (HH:mm) của hạn chốt đăng ký.',
      });
      return;
    }
    if (registrationDeadlineDate > startDate) {
      setSubmitResult({
        success: false,
        tournamentId: '',
        slug: '',
        eventsCreated: 0,
        message: isEn
          ? 'Registration deadline cannot be after the tournament start date.'
          : 'Hạn chốt đăng ký không được muộn hơn ngày bắt đầu thi đấu.',
      });
      return;
    }
    setIsSubmitting(true);
    try {
      const parsedRegulations = parseRegulationLines(regulationsText);
      const payload: CreateTournamentInput = {
        name: tournamentName,
        organizer,
        organizerId: user?.id,
        venue,
        startDate,
        endDate,
        registrationDeadline: buildVnDeadlineIso(
          registrationDeadlineDate,
          registrationDeadlineTime
        ),
        courtsCount,
        description,
        regulationsVi: parsedRegulations,
        regulationsEn: parsedRegulations,
        bannerUrl,
        totalPrizePool,
        contactPhone,
        contactEmail,
        prizeStructure: [
          { titleVi: 'Giải Nhất', titleEn: 'Champion', rewardVi: prizeFirst, rewardEn: prizeFirst },
          {
            titleVi: 'Giải Nhì',
            titleEn: 'Runner-up',
            rewardVi: prizeSecond,
            rewardEn: prizeSecond,
          },
          {
            titleVi: 'Đồng Giải Ba',
            titleEn: 'Third Place',
            rewardVi: prizeThird,
            rewardEn: prizeThird,
          },
        ],
        bankAccount: {
          bankId,
          bankName: SUPPORTED_BANKS.find((b) => b.id === bankId)?.name || 'MBBank',
          accountNumber,
          accountHolder,
          branch,
        },
        events: events.map((ev) => {
          const koConfig =
            ev.scoringPreset !== 'custom'
              ? { ...SCORING_PRESETS[ev.scoringPreset] }
              : normalizeStageConfig(
                  {
                    gamesPerMatch: ev.gamesPerMatch,
                    pointsPerGame: ev.pointsPerGame,
                    maxCapPoints: ev.maxCapPoints,
                    isSuddenDeath: ev.isSuddenDeath,
                  },
                  SCORING_PRESETS.bwf_standard_21_30
                );

          const grpConfig =
            ev.format === 'round_robin'
              ? koConfig
              : ev.groupScoringPreset !== 'custom'
                ? { ...SCORING_PRESETS[ev.groupScoringPreset] }
                : normalizeStageConfig(
                    {
                      gamesPerMatch: ev.groupGamesPerMatch,
                      pointsPerGame: ev.groupPointsPerGame,
                      maxCapPoints: ev.groupMaxCapPoints,
                      isSuddenDeath: ev.groupIsSuddenDeath,
                    },
                    SCORING_PRESETS.sudden_death_31
                  );

          return {
            id: ev.id,
            name: ev.name,
            eventType: ev.eventType,
            format: ev.format,
            maxEntries: ev.maxEntries || 16,
            pairingMode: ev.pairingMode || 'fixed_pair',
            pairingPreset: ev.pairingPreset,
            groupCount: ev.groupCount,
            advancingPerGroup: ev.advancingPerGroup,
            advancementRule: ev.advancementRule,
            knockoutMapping: ev.knockoutMapping,
            stageConfigs: {
              group: grpConfig,
              knockout: koConfig,
            },
            drawRules: {
              separateClubsInKnockoutRound1: ev.separateClubsR1,
              separateClubsInGroups: ev.separateClubsGroups,
              bwfSeedPlacement: ev.bwfSeeding,
            },
            prizeStructure:
              ev.hasCustomPrizes && (ev.prizeFirst || ev.prizeSecond || ev.prizeThird)
                ? [
                    {
                      titleVi: 'Giải Nhất',
                      titleEn: 'Champion',
                      rewardVi: ev.prizeFirst || 'Cúp + Huy chương Vàng',
                      rewardEn: ev.prizeFirst || 'Trophy + Gold Medal',
                    },
                    {
                      titleVi: 'Giải Nhì',
                      titleEn: 'Runner-up',
                      rewardVi: ev.prizeSecond || 'Huy chương Bạc',
                      rewardEn: ev.prizeSecond || 'Silver Medal',
                    },
                    {
                      titleVi: 'Đồng Giải Ba',
                      titleEn: 'Third Place',
                      rewardVi: ev.prizeThird || 'Huy chương Đồng',
                      rewardEn: ev.prizeThird || 'Bronze Medal',
                    },
                  ]
                : undefined,
            entryFee: ev.entryFee ?? 500000,
          } as CreateTournamentEventInput;
        }),
      };

      let result: CreateTournamentResult;
      if (isEditMode && editSlug) {
        result = await updateTournamentWithEvents(editSlug, payload);
      } else {
        result = await createTournamentWithEvents(payload);
      }
      setSubmitResult(result);
    } catch {
      setSubmitResult({
        success: false,
        tournamentId: '',
        slug: editSlug || '',
        eventsCreated: 0,
        message: 'Không thể lưu giải đấu. Vui lòng kiểm tra kết nối rồi thử lại.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return {
    tournamentName,
    setTournamentName,
    organizer,
    setOrganizer,
    venue,
    setVenue,
    startDate,
    setStartDate,
    endDate,
    setEndDate,
    registrationDeadlineDate,
    setRegistrationDeadlineDate,
    registrationDeadlineTime,
    setRegistrationDeadlineTime,
    courtsCount,
    setCourtsCount,
    description,
    setDescription,
    regulationsText,
    setRegulationsText,
    bannerUrl,
    setBannerUrl,
    totalPrizePool,
    setTotalPrizePool,
    contactPhone,
    setContactPhone,
    contactEmail,
    setContactEmail,
    prizeFirst,
    setPrizeFirst,
    prizeSecond,
    setPrizeSecond,
    prizeThird,
    setPrizeThird,
    bankId,
    setBankId,
    accountNumber,
    setAccountNumber,
    accountHolder,
    setAccountHolder,
    branch,
    setBranch,
    events,
    addEvent,
    removeEvent,
    updateEvent,
    currentStep,
    setCurrentStep,
    isEditMode,
    editSlug,
    isLoadingExisting,
    loadError,
    isSubmitting,
    submitResult,
    handleSaveTournament,
  };
}
