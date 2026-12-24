import { createClient } from '@/lib/supabase/client';
import { buildVnDeadlineIso, shiftIsoDate } from '@/lib/vnDateTime';
import { normalizePresetForEventType } from '@/components/organizer/tieredPairing';
import {
  MOCK_TOURNAMENTS,
  MockTournament,
  TournamentBankAccount,
  EventPrizeItem,
} from '@/data/mockTournaments';

const organizerProfileIdCache = new Map<string, string | null>();

export async function getOrganizerProfileIdForUser(userId?: string | null): Promise<string | null> {
  if (!userId || !isSupabaseConfigured() || userId.startsWith('user-')) {
    return null;
  }
  if (organizerProfileIdCache.has(userId)) {
    return organizerProfileIdCache.get(userId) ?? null;
  }
  try {
    const supabase = createClient();
    const { data, error } = await supabase
      .from('organizers')
      .select('id')
      .eq('user_id', userId)
      .maybeSingle();
    if (error) {
      return null;
    }
    const id = data?.id ?? null;
    organizerProfileIdCache.set(userId, id);
    return id;
  } catch {
    return null;
  }
}

export function isSupabaseConfigured(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return Boolean(url && key && !url.includes('mock.supabase.co') && key !== 'mock-key');
}

export interface TournamentFilter {
  status?: 'all' | 'live' | 'upcoming' | 'completed';
  publicOnly?: boolean;
}

const CUSTOM_TOURNAMENTS_KEY = 'badminton_custom_tournaments';
let inMemoryCustomTournaments: MockTournament[] = [];

/**
 * Lấy danh sách giải đấu do người dùng/BTC tự tạo (từ localStorage hoặc in-memory)
 */
export function getCustomTournaments(): MockTournament[] {
  if (typeof window !== 'undefined') {
    try {
      const stored = localStorage.getItem(CUSTOM_TOURNAMENTS_KEY);
      if (stored) {
        const parsed = JSON.parse(stored) as MockTournament[];
        const idSet = new Set(parsed.map((t) => t.id));
        for (const mem of inMemoryCustomTournaments) {
          if (!idSet.has(mem.id)) {
            parsed.unshift(mem);
          }
        }
        return parsed;
      }
    } catch {
      // ignore
    }
  }
  return inMemoryCustomTournaments;
}

/**
 * Lưu giải đấu do người dùng tạo vào bộ nhớ cục bộ
 */
export function saveCustomTournament(tournament: MockTournament): void {
  inMemoryCustomTournaments = [
    tournament,
    ...inMemoryCustomTournaments.filter(
      (t) => t.id !== tournament.id && t.slug !== tournament.slug
    ),
  ];
  if (typeof window !== 'undefined') {
    try {
      const current = getCustomTournaments();
      const updated = [
        tournament,
        ...current.filter((t) => t.id !== tournament.id && t.slug !== tournament.slug),
      ];
      localStorage.setItem(CUSTOM_TOURNAMENTS_KEY, JSON.stringify(updated));
    } catch {
      // ignore
    }
  }
}

/**
 * Xóa giải đấu do người dùng tạo
 */
export function deleteCustomTournament(idOrSlug: string): void {
  inMemoryCustomTournaments = inMemoryCustomTournaments.filter(
    (t) => t.id !== idOrSlug && t.slug !== idOrSlug
  );
  if (typeof window !== 'undefined') {
    try {
      const current = getCustomTournaments();
      const updated = current.filter((t) => t.id !== idOrSlug && t.slug !== idOrSlug);
      localStorage.setItem(CUSTOM_TOURNAMENTS_KEY, JSON.stringify(updated));
    } catch {
      // ignore
    }
  }
}

/**
 * Lấy danh sách giải đấu (kết hợp giải tự tạo + mock data hoặc Supabase)
 */
export async function getTournaments(filter?: TournamentFilter): Promise<MockTournament[]> {
  const custom = getCustomTournaments();
  const allTournaments = filter?.publicOnly
    ? custom.filter((tour) => !isSupabaseConfigured() || tour.id.startsWith('tour-'))
    : [...custom, ...MOCK_TOURNAMENTS];

  if (!isSupabaseConfigured()) {
    return filterTournamentsList(allTournaments, filter?.status);
  }

  try {
    const supabase = createClient();
    let query = supabase.from('tournaments').select('*');
    if (filter?.publicOnly) {
      query = query.eq('is_public', true).eq('sport_type', 'badminton').neq('status', 'draft');
    }

    if (filter?.status === 'live') {
      query = query.eq('status', 'in_progress');
    } else if (filter?.status === 'upcoming') {
      query = query.eq('status', 'registration_open');
    } else if (filter?.status === 'completed') {
      query = query.in('status', ['completed', 'archived']);
    }

    const { data, error } = await query;
    if (error && filter?.publicOnly) throw error;
    if (error || !data || data.length === 0) {
      return filterTournamentsList(allTournaments, filter?.status);
    }

    // Map dữ liệu từ Supabase sang giao diện MockTournament
    const dbTournaments: MockTournament[] = data.map((row: Record<string, unknown>) => {
      const rulesConfig = (row.rules_config || {}) as Record<string, unknown>;
      const name = String(row.name || '');
      const venue = String(row.venue || '');
      const address = String(row.address || venue);
      const organizer = String(rulesConfig.organizer_name || 'Ban Tổ Chức');
      const description = String(row.description || '');

      return {
        id: String(row.id || ''),
        bannerUrl: typeof row.banner_url === 'string' ? row.banner_url : undefined,
        slug: String(row.slug || ''),
        nameVi: name,
        nameEn: name,
        organizerVi: organizer,
        organizerEn: organizer,
        organizerId: String(row.organizer_id || ''),
        status: String(row.status || 'draft') as MockTournament['status'],
        startDate: String(row.start_date || ''),
        registrationDeadline: row.registration_deadline
          ? String(row.registration_deadline)
          : undefined,
        endDate: String(row.end_date || row.start_date || ''),
        venueVi: venue,
        venueEn: venue,
        addressVi: address,
        addressEn: address,
        totalPrizePool: Number(rulesConfig.total_prize_pool || 0),
        descriptionVi: description,
        descriptionEn: description,
        regulationsVi: [],
        regulationsEn: [],
        prizeStructure: [],
        events: [],
        courtsCount: Number(rulesConfig.courts_count || 4),
        contactPhone: String(rulesConfig.contact_phone || ''),
        contactEmail: String(rulesConfig.contact_email || ''),
      };
    });

    // Merge: DB records take priority over local data (deduplicate by id)
    const dbIds = new Set(dbTournaments.map((t) => t.id));
    const localOnly = allTournaments.filter((t) => !dbIds.has(t.id));
    const mergedTournaments = [...dbTournaments, ...localOnly];

    return filterTournamentsList(mergedTournaments, filter?.status);
  } catch (err) {
    if (filter?.publicOnly && !allTournaments.length) throw err;
    console.warn('getTournaments: Supabase query failed, using local data:', err);
    return filterTournamentsList(allTournaments, filter?.status);
  }
}

/**
 * Lấy chi tiết giải đấu theo slug URL
 */
export async function getTournamentBySlug(
  slug: string,
  options?: { publicOnly?: boolean }
): Promise<MockTournament | undefined> {
  const custom = getCustomTournaments();
  const foundCustom = custom.find((t) => t.slug === slug);
  const publicOnly = options?.publicOnly && isSupabaseConfigured();
  if (foundCustom && (!isSupabaseConfigured() || foundCustom.id.startsWith('tour-')))
    return foundCustom;

  const foundMock = MOCK_TOURNAMENTS.find((t) => t.slug === slug);
  if (foundMock && !publicOnly) return foundMock;

  if (!isSupabaseConfigured()) {
    return undefined;
  }

  try {
    const supabase = createClient();
    const { data, error } = await (supabase.from('tournaments') as any)
      .select('*, tournament_events(*)')
      .eq('slug', slug)
      .single();

    if (
      error ||
      !data ||
      (publicOnly &&
        (!data.is_public || data.status === 'draft' || data.sport_type !== 'badminton'))
    ) {
      return undefined;
    }

    return {
      id: data.id,
      slug: data.slug,
      bannerUrl: data.banner_url,
      organizerId: data.organizer_id,
      registrationDeadline: data.registration_deadline,
      nameVi: data.name,
      nameEn: data.name,
      organizerVi: data.rules_config?.organizer_name || 'Ban tổ chức',
      organizerEn: data.rules_config?.organizer_name || 'Organizing committee',
      status: data.status as any,
      startDate: data.start_date,
      endDate: data.end_date,
      venueVi: data.venue || '',
      venueEn: data.venue || '',
      addressVi: data.address || '',
      addressEn: data.address || '',
      courtsCount: data.rules_config?.courts_count || 4,
      contactPhone: data.rules_config?.contact_phone || '',
      contactEmail: data.rules_config?.contact_email || '',
      totalPrizePool: Number(data.rules_config?.total_prize_pool || 0),
      descriptionVi: data.description || '',
      descriptionEn: data.description || '',
      regulationsVi: data.rules_config?.regulations_vi ?? [],
      regulationsEn: data.rules_config?.regulations_en ?? [],
      prizeStructure: data.rules_config?.prize_structure ?? [],
      events: (data.tournament_events || []).map((ev: any) => ({
        id: ev.id,
        nameVi: ev.name,
        nameEn: ev.name,
        eventType: ev.event_type,
        maxEntries: ev.max_entries || 16,
        currentEntries: 0,
        entryFee: Number(ev.registration_fee ?? data.entry_fee ?? 500000),
        format: ev.format === 'group' ? 'round_robin' : ev.format,
        pairingMode: ev.stage_configs?.pairing_mode || 'fixed_pair',
        pairingPreset: ev.stage_configs?.pairing_preset,
        avoidSameClub: Boolean(ev.stage_configs?.avoid_same_club),
        groupCount: ev.stage_configs?.group_count,
        advancingPerGroup: ev.stage_configs?.advancing_per_group,
        advancementRule: ev.stage_configs?.advancement_rule,
        knockoutMapping: ev.stage_configs?.knockout_mapping,
        stageConfigs: {
          group: ev.stage_configs?.group_scoring,
          knockout: ev.stage_configs?.knockout_scoring,
          pairing_mode: ev.stage_configs?.pairing_mode,
          pairing_preset: ev.stage_configs?.pairing_preset,
          avoid_same_club: ev.stage_configs?.avoid_same_club,
        },
        drawRules: ev.stage_configs?.draw_rules,
        prizeStructure: ev.stage_configs?.prize_structure || ev.prizeStructure,
      })),
      bankAccount: data.rules_config?.bank_account,
    };
  } catch {
    return undefined;
  }
}

function filterTournamentsList(list: MockTournament[], status?: string): MockTournament[] {
  if (status === 'live') {
    return list.filter((t) => t.status === 'in_progress');
  }
  if (status === 'upcoming') {
    return list.filter((t) => t.status === 'registration_open');
  }
  if (status === 'completed') {
    return list.filter((t) => t.status === 'completed' || t.status === 'archived');
  }
  return list;
}

export interface CreateTournamentEventInput {
  id?: string;
  name: string;
  eventType: 'ms' | 'ws' | 'md' | 'wd' | 'xd';
  format: 'knockout' | 'group_knockout' | 'round_robin';
  pairingMode?: 'fixed_pair' | 'draw_tiered';
  pairingPreset?: string;
  avoidSameClub?: boolean;
  groupCount?: number;
  advancingPerGroup?: number;
  advancementRule?: string;
  knockoutMapping?: string;
  stageConfigs: Record<string, any>;
  drawRules?: Record<string, any>;
  prizeStructure?: EventPrizeItem[];
  maxEntries?: number;
  entryFee?: number;
}

export interface CreateTournamentInput {
  name: string;
  organizer?: string;
  organizerId?: string;
  venue?: string;
  startDate: string;
  endDate: string;
  registrationDeadline?: string;
  courtsCount?: number;
  description?: string;
  regulationsVi?: string[];
  regulationsEn?: string[];
  bannerUrl?: string;
  totalPrizePool?: number;
  contactPhone?: string;
  contactEmail?: string;
  prizeStructure?: {
    titleVi: string;
    titleEn: string;
    rewardVi: string;
    rewardEn: string;
  }[];
  bankAccount?: TournamentBankAccount;
  events: CreateTournamentEventInput[];
}

export interface CreateTournamentResult {
  success: boolean;
  tournamentId: string;
  slug: string;
  eventsCreated: number;
  message: string;
}

const BANNER_EXTS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export async function uploadTournamentBanner(file: File, userId: string): Promise<string> {
  const ext = BANNER_EXTS[file.type];
  if (!ext || file.size <= 0 || file.size > 5242880) {
    throw new Error('INVALID_BANNER_FILE');
  }
  if (!userId || !isSupabaseConfigured() || userId.startsWith('user-')) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('READ_FAILED'));
      reader.readAsDataURL(file);
    });
  }
  const supabase = createClient();
  const path = `${userId}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from('vt-banners').upload(path, file, {
    upsert: false,
    contentType: file.type,
  });
  if (error) {
    throw new Error(error.message || 'UPLOAD_FAILED');
  }
  const { data } = supabase.storage.from('vt-banners').getPublicUrl(path);
  if (!data?.publicUrl) {
    throw new Error('UPLOAD_FAILED');
  }
  return data.publicUrl;
}

export async function createTournamentWithEvents(
  input: CreateTournamentInput
): Promise<CreateTournamentResult> {
  const slug =
    input.name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^\w\s-]/g, '')
      .trim()
      .replace(/\s+/g, '-') +
    '-' +
    Date.now().toString().slice(-4);

  const fallbackId = `tour-${Date.now()}`;
  const resolvedDeadline =
    input.registrationDeadline || buildVnDeadlineIso(shiftIsoDate(input.startDate, -1), '23:59');
  const defaultRegsVi = [
    'Áp dụng luật thi đấu cầu lông hiện hành của BWF và Liên đoàn Cầu lông.',
    'Vận động viên có mặt trước giờ thi đấu 30 phút để điểm danh và khởi động.',
    'Trang phục và giày thi đấu chuẩn thể thao chuyên dụng.',
  ];
  const defaultRegsEn = [
    'Matches played under current BWF regulations.',
    'Athletes must arrive 30 minutes before match time for check-in.',
    'Proper sports attire and non-marking badminton shoes required.',
  ];
  const resolvedRegsVi = input.regulationsVi ?? defaultRegsVi;
  const resolvedRegsEn = input.regulationsEn ?? input.regulationsVi ?? defaultRegsEn;

  // Tạo đối tượng MockTournament hoàn chỉnh dựa trên chính xác thông tin BTC nhập vào
  const newTournament: MockTournament = {
    id: fallbackId,
    slug,
    nameVi: input.name,
    nameEn: input.name,
    organizerVi: input.organizer || 'Ban Tổ Chức Giải',
    organizerEn: input.organizer || 'Organizing Committee',
    organizerId: input.organizerId,
    bannerUrl: input.bannerUrl?.trim() || undefined,
    status: 'registration_open',
    startDate: input.startDate,
    endDate: input.endDate,
    registrationDeadline: resolvedDeadline,
    venueVi: input.venue || 'Nhà Thi Đấu Thể Thao',
    venueEn: input.venue || 'Sports Arena',
    addressVi: input.venue || 'Việt Nam',
    addressEn: input.venue || 'Vietnam',
    courtsCount: input.courtsCount || 4,
    contactPhone: input.contactPhone || '',
    contactEmail: input.contactEmail || '',
    totalPrizePool: typeof input.totalPrizePool === 'number' ? input.totalPrizePool : 0,
    descriptionVi: input.description || 'Giải đấu cầu lông mở rộng dành cho các VĐV.',
    descriptionEn: input.description || 'Open badminton tournament for all athletes.',
    regulationsVi: resolvedRegsVi,
    regulationsEn: resolvedRegsEn,
    prizeStructure:
      input.prizeStructure && input.prizeStructure.length > 0
        ? input.prizeStructure
        : [
            {
              titleVi: 'Giải Nhất',
              titleEn: 'Champion',
              rewardVi: 'Cúp + Huy chương Vàng',
              rewardEn: 'Trophy + Gold Medal',
            },
            {
              titleVi: 'Giải Nhì',
              titleEn: 'Runner-up',
              rewardVi: 'Huy chương Bạc',
              rewardEn: 'Silver Medal',
            },
            {
              titleVi: 'Đồng Giải Ba',
              titleEn: 'Third Place',
              rewardVi: 'Huy chương Đồng',
              rewardEn: 'Bronze Medal',
            },
          ],
    events: input.events.map((ev, idx) => ({
      id: `evt-${fallbackId}-${idx + 1}`,
      nameVi: ev.name,
      nameEn: ev.name,
      eventType: ev.eventType,
      maxEntries: ev.maxEntries || 16,
      currentEntries: 0,
      entryFee: ev.entryFee ?? 500000,
      format: ev.format,
      pairingMode: ev.pairingMode,
      pairingPreset: ev.pairingPreset,
      groupCount: ev.groupCount,
      advancingPerGroup: ev.advancingPerGroup,
      advancementRule: ev.advancementRule,
      knockoutMapping: ev.knockoutMapping,
      stageConfigs: ev.stageConfigs,
      drawRules: ev.drawRules,
      prizeStructure: ev.prizeStructure,
    })),
    bankAccount: input.bankAccount,
  };

  if (!isSupabaseConfigured()) {
    saveCustomTournament(newTournament);
    return {
      success: true,
      tournamentId: fallbackId,
      slug,
      eventsCreated: input.events.length,
      message: `Đã tạo giải "${input.name}" với ${input.events.length} nội dung (Lưu trữ thành công)`,
    };
  }

  try {
    const supabase = createClient();

    const { data: organizer } = await supabase
      .from('organizers')
      .select('id')
      .eq('user_id', input.organizerId ?? '')
      .maybeSingle();
    const { data: tourData, error: tourError } = await (supabase.from('tournaments') as any)
      .insert({
        name: input.name,
        slug,
        organizer_id: organizer?.id,
        sport_type: 'badminton',
        venue: input.venue,
        address: input.venue || 'Việt Nam',
        banner_url: input.bannerUrl?.trim() || null,
        start_date: input.startDate,
        end_date: input.endDate,
        registration_deadline: resolvedDeadline,
        entry_fee: input.events[0]?.entryFee ?? 500000,
        status: 'registration_open',
        description: input.description,
        rules_config: {
          organizer_name: input.organizer || 'Ban Tổ Chức Giải',
          bank_account: input.bankAccount,
          contact_phone: input.contactPhone,
          contact_email: input.contactEmail,
          total_prize_pool: input.totalPrizePool,
          prize_structure: input.prizeStructure,
          courts_count: input.courtsCount || 4,
          regulations_vi: resolvedRegsVi,
          regulations_en: resolvedRegsEn,
        },
      })
      .select('id')
      .single();

    if (tourError || !tourData) {
      console.warn('Supabase tournament insert failed:', tourError?.message);
      throw new Error('Không lưu được giải. Kiểm tra tài khoản BTC.');
    }

    const tournamentId = tourData.id;

    // Cập nhật id của newTournament sang ID thật của Supabase
    newTournament.id = tournamentId;
    newTournament.organizerId = organizer?.id ?? newTournament.organizerId;
    // 2. Tạo các nội dung thi đấu (khớp chính xác 100% schema bảng tournament_events)
    const eventPayloads = input.events.map((ev) => ({
      tournament_id: tournamentId,
      name: ev.name,
      event_type: ev.eventType,
      format: ev.format === 'round_robin' ? 'group' : ev.format,
      max_entries: ev.maxEntries || 16,
      registration_fee: ev.entryFee ?? 500000,
      stage_configs: {
        group_count: ev.groupCount || 2,
        advancing_per_group: ev.advancingPerGroup || 2,
        advancement_rule: ev.advancementRule || 'best_runner_ups',
        knockout_mapping: ev.knockoutMapping || 'cross_p1',
        group_scoring: ev.stageConfigs?.group,
        knockout_scoring: ev.stageConfigs?.knockout,
        draw_rules: ev.drawRules,
        prize_structure: ev.prizeStructure,
        pairing_mode:
          ev.eventType === 'md' || ev.eventType === 'wd' || ev.eventType === 'xd'
            ? ev.pairingMode || 'fixed_pair'
            : 'fixed_pair',
        pairing_preset:
          ev.pairingMode === 'draw_tiered'
            ? normalizePresetForEventType(ev.eventType, ev.pairingPreset)
            : undefined,
      },
    }));

    const { error: eventError } = await (supabase.from('tournament_events') as any).insert(
      eventPayloads
    );
    if (eventError) {
      return {
        success: false,
        tournamentId,
        slug,
        eventsCreated: 0,
        message: 'Đã tạo giải nhưng chưa lưu được nội dung thi đấu. Vui lòng chỉnh sửa giải.',
      };
    }

    return {
      success: true,
      tournamentId,
      slug,
      eventsCreated: eventPayloads.length,
      message: `Đã tạo giải "${input.name}" với ${eventPayloads.length} nội dung thành công (Đã đồng bộ Cơ sở dữ liệu Cloud)!`,
    };
  } catch {
    return {
      success: false,
      tournamentId: '',
      slug,
      eventsCreated: 0,
      message: 'Chưa lưu được giải. Kiểm tra quyền BTC và kết nối.',
    };
  }
}

/**
 * Cập nhật/điều chỉnh thông tin giải đấu và các nội dung đã tạo
 */
export async function updateTournamentWithEvents(
  slugOrId: string,
  input: CreateTournamentInput
): Promise<CreateTournamentResult> {
  const existing = await getTournamentBySlug(slugOrId);
  const targetId = existing?.id || `tour-${Date.now()}`;
  const targetSlug = existing?.slug || slugOrId;
  const resolvedDeadline =
    input.registrationDeadline ||
    existing?.registrationDeadline ||
    buildVnDeadlineIso(shiftIsoDate(input.startDate, -1), '23:59');
  const resolvedBannerUrl =
    input.bannerUrl !== undefined ? input.bannerUrl.trim() || undefined : existing?.bannerUrl;
  const resolvedRegsVi =
    input.regulationsVi !== undefined ? input.regulationsVi : existing?.regulationsVi || [];
  const resolvedRegsEn =
    input.regulationsEn !== undefined
      ? input.regulationsEn
      : input.regulationsVi !== undefined
        ? input.regulationsVi
        : existing?.regulationsEn || resolvedRegsVi;

  const updatedTournament: MockTournament = {
    id: targetId,
    slug: targetSlug,
    nameVi: input.name,
    nameEn: input.name,
    organizerVi: input.organizer || existing?.organizerVi || 'Ban Tổ Chức Giải',
    organizerEn: input.organizer || existing?.organizerEn || 'Organizing Committee',
    organizerId: existing?.organizerId ?? input.organizerId,
    bannerUrl: resolvedBannerUrl,
    status: existing?.status || 'registration_open',
    startDate: input.startDate,
    endDate: input.endDate,
    registrationDeadline: resolvedDeadline,
    venueVi: input.venue || 'Nhà Thi Đấu Thể Thao',
    venueEn: input.venue || 'Sports Arena',
    addressVi: input.venue || 'Việt Nam',
    addressEn: input.venue || 'Vietnam',
    courtsCount: input.courtsCount || existing?.courtsCount || 4,
    contactPhone: input.contactPhone || existing?.contactPhone || '',
    contactEmail: input.contactEmail || existing?.contactEmail || '',
    totalPrizePool:
      typeof input.totalPrizePool === 'number'
        ? input.totalPrizePool
        : existing?.totalPrizePool || 0,
    descriptionVi: input.description || existing?.descriptionVi || '',
    descriptionEn: input.description || existing?.descriptionEn || '',
    regulationsVi: resolvedRegsVi,
    regulationsEn: resolvedRegsEn,
    prizeStructure:
      input.prizeStructure && input.prizeStructure.length > 0
        ? input.prizeStructure
        : existing?.prizeStructure || [
            {
              titleVi: 'Giải Nhất',
              titleEn: 'Champion',
              rewardVi: 'Cúp + Huy chương Vàng',
              rewardEn: 'Trophy + Gold Medal',
            },
            {
              titleVi: 'Giải Nhì',
              titleEn: 'Runner-up',
              rewardVi: 'Huy chương Bạc',
              rewardEn: 'Silver Medal',
            },
            {
              titleVi: 'Đồng Giải Ba',
              titleEn: 'Third Place',
              rewardVi: 'Huy chương Đồng',
              rewardEn: 'Bronze Medal',
            },
          ],
    events: input.events.map((ev, idx) => ({
      id: existing?.events[idx]?.id || `evt-${targetId}-${idx + 1}`,
      nameVi: ev.name,
      nameEn: ev.name,
      eventType: ev.eventType,
      maxEntries: ev.maxEntries || 16,
      currentEntries: existing?.events[idx]?.currentEntries || 0,
      entryFee: ev.entryFee ?? 500000,
      format: ev.format,
      pairingMode: ev.pairingMode,
      pairingPreset: ev.pairingPreset,
      groupCount: ev.groupCount,
      advancingPerGroup: ev.advancingPerGroup,
      advancementRule: ev.advancementRule,
      knockoutMapping: ev.knockoutMapping,
      stageConfigs: ev.stageConfigs,
      drawRules: ev.drawRules,
      prizeStructure: ev.prizeStructure,
    })),
    bankAccount: input.bankAccount || existing?.bankAccount,
    liveMatches: existing?.liveMatches,
    podium: existing?.podium,
  };

  if (!isSupabaseConfigured() || targetId.startsWith('tour-'))
    saveCustomTournament(updatedTournament);

  if (isSupabaseConfigured() && !targetId.startsWith('tour-')) {
    try {
      const supabase = createClient();
      const { error: updateError, data: updated } = await (supabase.from('tournaments') as any)
        .update({
          name: input.name,
          venue: input.venue,
          address: input.venue || 'Việt Nam',
          banner_url: resolvedBannerUrl ?? null,
          start_date: input.startDate,
          end_date: input.endDate,
          registration_deadline: resolvedDeadline,
          description: input.description,
          entry_fee: input.events[0]?.entryFee ?? 0,
          rules_config: {
            organizer_name: input.organizer || 'Ban Tổ Chức Giải',
            bank_account: input.bankAccount,
            courts_count: input.courtsCount || 4,
            contact_phone: input.contactPhone,
            contact_email: input.contactEmail,
            prize_structure: input.prizeStructure,
            total_prize_pool: input.totalPrizePool,
            regulations_vi: resolvedRegsVi,
            regulations_en: resolvedRegsEn,
          },
        })
        .eq('slug', targetSlug)
        .select('id')
        .single();
      if (updateError || !updated) throw updateError || Error('UPDATE_FAILED');

      const { data: tourData } = await (supabase.from('tournaments') as any)
        .select('id')
        .eq('slug', targetSlug)
        .single();

      if (tourData?.id) {
        const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        const matchedPairs = input.events.map((ev, idx) => {
          const existingEv =
            (ev.id ? existing?.events.find((x) => x.id === ev.id) : undefined) ??
            existing?.events[idx];
          const isDoublesType =
            ev.eventType === 'md' || ev.eventType === 'wd' || ev.eventType === 'xd';
          const pairingMode = isDoublesType
            ? ev.pairingMode || existingEv?.pairingMode || 'fixed_pair'
            : 'fixed_pair';
          const pairingPreset =
            pairingMode === 'draw_tiered'
              ? normalizePresetForEventType(
                  ev.eventType,
                  ev.pairingPreset || existingEv?.pairingPreset
                )
              : undefined;
          return {
            existingId:
              existingEv?.id && uuidPattern.test(existingEv.id) ? existingEv.id : undefined,
            payload: {
              tournament_id: tourData.id,
              name: ev.name,
              event_type: ev.eventType,
              format: ev.format === 'round_robin' ? 'group' : ev.format,
              max_entries: ev.maxEntries || existingEv?.maxEntries || 16,
              registration_fee: ev.entryFee ?? 500000,
              stage_configs: {
                group_count: ev.groupCount || 2,
                advancing_per_group: ev.advancingPerGroup || 2,
                advancement_rule: ev.advancementRule || 'best_runner_ups',
                knockout_mapping: ev.knockoutMapping || 'cross_p1',
                group_scoring: ev.stageConfigs?.group,
                knockout_scoring: ev.stageConfigs?.knockout,
                draw_rules: ev.drawRules,
                prize_structure: ev.prizeStructure,
                pairing_mode: pairingMode,
                pairing_preset: pairingPreset,
                avoid_same_club: existingEv?.avoidSameClub ?? false,
              },
            },
          };
        });

        for (const item of matchedPairs) {
          if (!item.existingId) continue;
          const { error: rowErr } = await (supabase.from('tournament_events') as any)
            .update(item.payload)
            .eq('id', item.existingId)
            .eq('tournament_id', tourData.id);
          if (rowErr) throw rowErr;
        }

        const newPayloads = matchedPairs
          .filter((item) => !item.existingId)
          .map((item) => item.payload);
        if (newPayloads.length > 0) {
          const { error: upsertError } = await (supabase.from('tournament_events') as any).upsert(
            newPayloads,
            { onConflict: 'tournament_id,event_type,name' }
          );
          if (upsertError) throw upsertError;
        }
      }
    } catch (err) {
      return {
        success: false,
        tournamentId: targetId,
        slug: targetSlug,
        eventsCreated: 0,
        message: 'Không thể cập nhật giải. Kiểm tra thông tin và quyền quản lý.',
      };
    }
  }

  return {
    success: true,
    tournamentId: targetId,
    slug: targetSlug,
    eventsCreated: input.events.length,
    message: `Đã cập nhật thông tin giải "${input.name}" thành công!`,
  };
}
