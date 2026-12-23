import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import RegistrationsPage from './RegistrationsPage';

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  authState: {
    user: { id: 'user-org-1', email: 'org@test.vn', fullName: 'BTC', role: 'organizer' },
    isLoading: false,
    isAdmin: false,
    isOrganizer: true,
  },
  supabaseConfigured: true,
  authUserResult: {
    data: {
      user: {
        id: 'user-org-1',
        app_metadata: { role: 'organizer' },
      },
    },
    error: null,
  },
  tournamentResult: {
    data: {
      id: 'tour-uuid-1',
      slug: 'ha-noi-open',
      name: 'Hà Nội Open 2026',
      organizer_id: 'org-owner-id',
      status: 'registration_open',
      start_date: '2026-12-15',
      end_date: '2026-12-16',
      venue: 'Nhà thi đấu Cầu Giấy',
      address: 'Hà Nội',
      is_public: true,
    },
    error: null as unknown,
  },
  organizerResult: {
    data: { id: 'org-owner-id' } as { id: string } | null,
    error: null as unknown,
  },
  eventsResult: {
    data: [
      {
        id: 'ev-md',
        name: 'Đôi nam phong trào',
        event_type: 'md',
        registration_fee: 500000,
        max_entries: 32,
        stage_configs: {} as Record<string, unknown>,
      },
    ],
    error: null as unknown,
  },
  registrationsResult: {
    data: [] as Record<string, unknown>[],
    error: null as unknown,
  },
  entriesResult: {
    data: [] as Record<string, unknown>[],
    error: null as unknown,
  },
  matchesResult: {
    data: [] as Record<string, unknown>[],
    error: null as unknown,
  },
  regFetchCount: 0,
  createSignedUrl: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useParams: () => ({ slug: 'ha-noi-open' }),
  useRouter: () => ({ push: mocks.push }),
}));

vi.mock('@/i18n', () => ({
  useLanguage: () => ({ locale: 'vi', setLocale: vi.fn() }),
}));

vi.mock('@/lib/context/AuthContext', () => ({
  useAuth: () => mocks.authState,
}));

vi.mock('@/components/home/PublicLayout', () => ({
  PublicLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock('@/lib/services/tournamentService', () => ({
  isSupabaseConfigured: () => mocks.supabaseConfigured,
}));

vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    auth: {
      getUser: vi.fn(async () => mocks.authUserResult),
    },
    from: (table: string) => {
      if (table === 'tournaments') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => mocks.tournamentResult,
            }),
          }),
        };
      }
      if (table === 'organizers') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => mocks.organizerResult,
            }),
          }),
        };
      }
      if (table === 'tournament_events') {
        return {
          select: () => ({
            eq: () => ({
              order: async () => mocks.eventsResult,
            }),
          }),
        };
      }
      if (table === 'tournament_registrations') {
        mocks.regFetchCount += 1;
        return {
          select: () => ({
            eq: () => ({
              order: async () => mocks.registrationsResult,
            }),
          }),
        };
      }
      if (table === 'tournament_entries') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                order: () => ({
                  returns: async () => mocks.entriesResult,
                }),
              }),
            }),
          }),
        };
      }
      if (table === 'tournament_matches') {
        return {
          select: () => ({
            eq: () => ({
              limit: () => ({
                returns: async () => mocks.matchesResult,
              }),
            }),
          }),
        };
      }
      throw new Error(`Unexpected table ${table}`);
    },
    storage: {
      from: (bucket: string) => {
        if (bucket !== 'vt-receipts') throw new Error(`Unexpected bucket ${bucket}`);
        return {
          createSignedUrl: mocks.createSignedUrl,
        };
      },
    },
    rpc: mocks.rpc,
  }),
}));

function buildPendingRegistration() {
  return {
    id: 'reg-101',
    tournament_id: 'tour-uuid-1',
    event_id: 'ev-md',
    athlete_id: 'ath-1',
    partner_id: 'ath-2',
    partner_name: 'Trần Hoàng',
    team_name: 'Nguyễn Minh / Trần Hoàng',
    club: 'CLB Sao Mai',
    status: 'pending',
    payment_status: 'unpaid',
    payment_amount: 500000,
    payment_ref: 'VT9988776655AABB',
    waitlist_expires_at: null,
    notes: 'Contact 0901234567',
    admin_notes: null,
    registered_at: '2026-12-15T09:00:00+07:00',
    reviewed_at: null,
    athlete: {
      id: 'ath-1',
      full_name: 'Nguyễn Minh',
      display_name: 'Nguyễn Minh',
      phone: '0901234567',
      email: 'minh@example.com',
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
    event: {
      id: 'ev-md',
      name: 'Đôi nam phong trào',
      event_type: 'md',
      registration_fee: 500000,
      max_entries: 32,
    },
    proofs: [
      {
        id: 'proof-1',
        storage_path: 'user-athlete-1/reg-101/receipt.jpg',
        submitted_by: 'user-athlete-1',
        created_at: '2026-12-15T09:05:00+07:00',
        verified_at: null,
        verified_by: null,
      },
    ],
  };
}

describe('RegistrationsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.supabaseConfigured = true;
    mocks.authState = {
      user: { id: 'user-org-1', email: 'org@test.vn', fullName: 'BTC', role: 'organizer' },
      isLoading: false,
      isAdmin: false,
      isOrganizer: true,
    };
    mocks.authUserResult = {
      data: {
        user: {
          id: 'user-org-1',
          app_metadata: { role: 'organizer' },
        },
      },
      error: null,
    };
    mocks.organizerResult = { data: { id: 'org-owner-id' }, error: null };
    mocks.eventsResult = {
      data: [
        {
          id: 'ev-md',
          name: 'Đôi nam phong trào',
          event_type: 'md',
          registration_fee: 500000,
          max_entries: 32,
          stage_configs: {},
        },
      ],
      error: null,
    };
    mocks.registrationsResult = { data: [buildPendingRegistration()], error: null };
    mocks.entriesResult = { data: [], error: null };
    mocks.matchesResult = { data: [], error: null };
    mocks.regFetchCount = 0;
    mocks.createSignedUrl.mockResolvedValue({
      data: { signedUrl: 'https://storage.example.local/signed?token=abc' },
      error: null,
    });
    mocks.rpc.mockResolvedValue({
      data: {
        success: true,
        registration_id: 'reg-101',
        status: 'approved',
        payment_status: 'paid',
        entry_id: 'entry-1',
        reviewed_at: '2026-12-15T09:30:00+07:00',
        admin_notes: null,
      },
      error: null,
    });
  });

  it('blocks non-owner organizer and hides all registration data', async () => {
    mocks.organizerResult = { data: { id: 'org-other-id' }, error: null };

    render(<RegistrationsPage />);

    expect(await screen.findByText('Bạn không có quyền quản lý giải này')).toBeInTheDocument();
    expect(screen.queryByText('Nguyễn Minh / Trần Hoàng')).not.toBeInTheDocument();
    expect(screen.queryByText('VT9988776655AABB')).not.toBeInTheDocument();
  });

  it('allows tournament owner (via organizers.id) and displays pending receipt without marking paid', async () => {
    render(<RegistrationsPage />);

    expect(await screen.findByText('Nguyễn Minh / Trần Hoàng')).toBeInTheDocument();
    expect(screen.getByText('VT9988776655AABB')).toBeInTheDocument();
    expect(screen.getByText('Chờ duyệt')).toBeInTheDocument();
    expect(screen.getByText('Chờ đối soát')).toBeInTheDocument();
    expect(within(screen.getByRole('table')).queryByText('Đã thanh toán')).not.toBeInTheDocument();
  });

  it('allows platform admin via JWT app_metadata.role without organizer row', async () => {
    mocks.authState = {
      user: { id: 'admin-1', email: 'admin@test.vn', fullName: 'Admin', role: 'admin' },
      isLoading: false,
      isAdmin: true,
      isOrganizer: true,
    };
    mocks.authUserResult = {
      data: { user: { id: 'admin-1', app_metadata: { role: 'admin' } } },
      error: null,
    };
    mocks.organizerResult = { data: null, error: null };

    render(<RegistrationsPage />);

    expect(await screen.findByText('Quản trị viên hệ thống')).toBeInTheDocument();
    expect(screen.getByText('Nguyễn Minh / Trần Hoàng')).toBeInTheDocument();
  });

  it('requests a 60s signed URL from vt-receipts and surfaces actionable error on failure', async () => {
    mocks.createSignedUrl.mockResolvedValueOnce({
      data: null,
      error: new Error('OBJECT_NOT_FOUND'),
    });

    render(<RegistrationsPage />);
    const viewBtn = await screen.findByRole('button', { name: /Xem biên lai/i });
    fireEvent.click(viewBtn);

    await waitFor(() => {
      expect(mocks.createSignedUrl).toHaveBeenCalledWith('user-athlete-1/reg-101/receipt.jpg', 60);
    });

    expect(
      await screen.findAllByText(/Không tạo được đường dẫn tạm thời cho biên lai/i)
    ).not.toHaveLength(0);

    mocks.createSignedUrl.mockResolvedValueOnce({
      data: { signedUrl: 'https://storage.example.local/signed?token=fresh' },
      error: null,
    });

    const retryBtn = screen.getByRole('button', { name: 'Thử lại' });
    fireEvent.click(retryBtn);

    expect(
      await screen.findByRole('link', { name: /Mở tab mới \(hết hạn sau 60s\)/i })
    ).toHaveAttribute('href', 'https://storage.example.local/signed?token=fresh');
  });

  it('keeps state unchanged when approval RPC fails and updates only after RPC succeeds', async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: null,
      error: { message: 'FORBIDDEN' },
    });

    render(<RegistrationsPage />);
    const confirmBtn = await screen.findByRole('button', { name: /Xác nhận tiền về/i });
    fireEvent.click(confirmBtn);

    expect(await screen.findByRole('alert')).toHaveTextContent(/Bạn không có quyền đối soát/);
    expect(screen.getByText('Chờ đối soát')).toBeInTheDocument();

    const approvedRow = {
      ...buildPendingRegistration(),
      status: 'approved',
      payment_status: 'paid',
      reviewed_at: '2026-12-15T09:30:00+07:00',
      proofs: [
        {
          id: 'proof-1',
          storage_path: 'user-athlete-1/reg-101/receipt.jpg',
          submitted_by: 'user-athlete-1',
          created_at: '2026-12-15T09:05:00+07:00',
          verified_at: '2026-12-15T09:30:00+07:00',
          verified_by: 'user-org-1',
        },
      ],
    };
    mocks.registrationsResult = { data: [approvedRow], error: null };

    fireEvent.click(screen.getByRole('button', { name: /Xác nhận tiền về/i }));

    await waitFor(() => {
      expect(mocks.rpc).toHaveBeenLastCalledWith('review_vt_registration', {
        p_registration: 'reg-101',
        p_paid: true,
        p_note: null,
      });
    });

    expect(await screen.findByText('Đã duyệt')).toBeInTheDocument();
  });

  it('requires rejection reason and calls RPC with p_paid=false and p_note', async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: {
        success: true,
        registration_id: 'reg-101',
        status: 'rejected',
        payment_status: 'unpaid',
        entry_id: null,
        reviewed_at: '2026-12-15T09:40:00+07:00',
        admin_notes: 'Sai nội dung chuyển khoản',
      },
      error: null,
    });

    render(<RegistrationsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Từ chối' }));

    const confirmReject = await screen.findByRole('button', { name: /Xác nhận từ chối/i });
    fireEvent.click(confirmReject);

    expect(await screen.findByText(/Vui lòng nhập lý do từ chối/i)).toBeInTheDocument();
    expect(mocks.rpc).not.toHaveBeenCalled();

    const textarea = screen.getByRole('textbox');
    fireEvent.change(textarea, { target: { value: 'Sai nội dung chuyển khoản' } });

    const rejectedRow = {
      ...buildPendingRegistration(),
      status: 'rejected',
      payment_status: 'unpaid',
      admin_notes: 'Sai nội dung chuyển khoản',
      reviewed_at: '2026-12-15T09:40:00+07:00',
    };
    mocks.registrationsResult = { data: [rejectedRow], error: null };

    fireEvent.click(confirmReject);

    await waitFor(() => {
      expect(mocks.rpc).toHaveBeenCalledWith('review_vt_registration', {
        p_registration: 'reg-101',
        p_paid: false,
        p_note: 'Sai nội dung chuyển khoản',
      });
    });

    expect(await screen.findByText('Từ chối')).toBeInTheDocument();
    expect(screen.getByText('Sai nội dung chuyển khoản')).toBeInTheDocument();
  });

  it('updates skill tier optimistically without full-page reload or re-fetching registrations', async () => {
    mocks.eventsResult = {
      data: [
        {
          id: 'ev-md',
          name: 'Đôi nam chia trình',
          event_type: 'md',
          registration_fee: 100000,
          max_entries: 16,
          stage_configs: { pairing_mode: 'draw_tiered', pairing_preset: '4_tier' },
        },
      ],
      error: null,
    };
    mocks.registrationsResult = {
      data: [
        {
          id: 'reg-tiered-1',
          tournament_id: 'tour-uuid-1',
          event_id: 'ev-md',
          athlete_id: 'ath-tiered-1',
          partner_id: null,
          partner_name: null,
          team_name: 'A Hiên',
          club: null,
          status: 'approved',
          payment_status: 'paid',
          payment_amount: 100000,
          payment_ref: 'MAN8899001122',
          waitlist_expires_at: null,
          notes: 'BTC thêm thủ công',
          admin_notes: null,
          pairing_tier: null,
          paired_entry_id: null,
          registered_at: '2026-12-16T09:00:00+07:00',
          reviewed_at: '2026-12-16T09:00:00+07:00',
          athlete: {
            id: 'ath-tiered-1',
            full_name: 'A Hiên',
            display_name: 'A Hiên',
            phone: null,
            email: null,
            club: null,
          },
          partner: null,
          event: mocks.eventsResult.data[0],
          proofs: [],
        },
      ],
      error: null,
    };
    mocks.rpc.mockResolvedValueOnce({
      data: { success: true, updated_count: 1 },
      error: null,
    });

    render(<RegistrationsPage />);
    const pairingTab = await screen.findByRole('tab', { name: /Chia trình & Ghép cặp/i });
    fireEvent.click(pairingTab);

    const tierGroup = await screen.findByRole('group', { name: 'Chọn giỏ trình cho A Hiên' });
    const tierB = within(tierGroup).getByRole('button', { name: 'B' });
    const initialFetchCount = mocks.regFetchCount;

    fireEvent.click(tierB);

    const updatedTierGroup = await screen.findByRole('group', {
      name: 'Chọn giỏ trình cho A Hiên',
    });
    expect(within(updatedTierGroup).getByRole('button', { name: 'B' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(screen.queryByText(/Đang tải dữ liệu đối soát/i)).not.toBeInTheDocument();

    await waitFor(() => {
      expect(mocks.rpc).toHaveBeenCalledWith('update_registration_tiers', {
        p_event: 'ev-md',
        p_assignments: [{ registration_id: 'reg-tiered-1', pairing_tier: 'B' }],
      });
    });

    expect(mocks.regFetchCount).toBe(initialFetchCount);
    expect(screen.queryByText(/Đang tải dữ liệu đối soát/i)).not.toBeInTheDocument();
  });

  it('organizes Mixed Doubles (xd) into opposing mirror pots, assigns unassigned players into the opposing column, and supports sorted list view', async () => {
    const xdEvent = {
      id: 'ev-xd',
      name: 'Đôi Nam Nữ',
      event_type: 'xd',
      registration_fee: 100000,
      max_entries: 16,
      stage_configs: { pairing_mode: 'draw_tiered', pairing_preset: '4_tier' },
    };
    mocks.eventsResult = { data: [xdEvent], error: null };
    mocks.registrationsResult = {
      data: [
        {
          id: 'reg-xd-1',
          tournament_id: 'tour-uuid-1',
          event_id: 'ev-xd',
          athlete_id: 'ath-xd-1',
          partner_id: null,
          partner_name: null,
          team_name: 'Thạnh',
          club: null,
          status: 'approved',
          payment_status: 'paid',
          payment_amount: 100000,
          payment_ref: 'MAN111222333',
          waitlist_expires_at: null,
          notes: null,
          admin_notes: null,
          pairing_tier: 'MA',
          paired_entry_id: null,
          registered_at: '2026-12-16T09:00:00+07:00',
          reviewed_at: '2026-12-16T09:00:00+07:00',
          athlete: {
            id: 'ath-xd-1',
            full_name: 'Thạnh',
            display_name: 'Thạnh',
            phone: null,
            email: null,
            club: null,
          },
          partner: null,
          event: xdEvent,
          proofs: [],
        },
        {
          id: 'reg-xd-2',
          tournament_id: 'tour-uuid-1',
          event_id: 'ev-xd',
          athlete_id: 'ath-xd-2',
          partner_id: null,
          partner_name: null,
          team_name: 'Huyền',
          club: null,
          status: 'approved',
          payment_status: 'paid',
          payment_amount: 100000,
          payment_ref: 'MAN111222334',
          waitlist_expires_at: null,
          notes: null,
          admin_notes: null,
          pairing_tier: null,
          paired_entry_id: null,
          registered_at: '2026-12-16T09:01:00+07:00',
          reviewed_at: '2026-12-16T09:01:00+07:00',
          athlete: {
            id: 'ath-xd-2',
            full_name: 'Huyền',
            display_name: 'Huyền',
            phone: null,
            email: null,
            club: null,
          },
          partner: null,
          event: xdEvent,
          proofs: [],
        },
      ],
      error: null,
    };
    mocks.rpc.mockResolvedValueOnce({
      data: { success: true, updated_count: 1 },
      error: null,
    });

    render(<RegistrationsPage />);
    const pairingTab = await screen.findByRole('tab', { name: /Chia trình & Ghép cặp/i });
    fireEvent.click(pairingTab);

    // Assigned player sits directly in the opposing mirror pot with compact same-gender chips + gender flip.
    const thanhGroup = await screen.findByRole('group', { name: 'Chọn giỏ trình cho Thạnh' });
    expect(within(thanhGroup).getByRole('button', { name: 'Nam A' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(
      within(thanhGroup).getByRole('button', { name: 'Chuyển Thạnh sang Nữ' })
    ).toBeInTheDocument();

    // Unassigned player starts in the intake box with full Nam & Nữ tracks.
    const huyenGroup = screen.getByRole('group', { name: 'Chọn giỏ trình cho Huyền' });
    expect(within(huyenGroup).getByRole('button', { name: 'Nam A' })).toHaveAttribute(
      'aria-pressed',
      'false'
    );
    const nuDBtn = within(huyenGroup).getByRole('button', { name: 'Nữ D' });
    fireEvent.click(nuDBtn);

    const movedHuyenGroup = await screen.findByRole('group', { name: 'Chọn giỏ trình cho Huyền' });
    expect(within(movedHuyenGroup).getByRole('button', { name: 'Nữ D' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(screen.queryByText(/Chưa phân trình \(/i)).not.toBeInTheDocument();
    await waitFor(() => {
      expect(mocks.rpc).toHaveBeenCalledWith('update_registration_tiers', {
        p_event: 'ev-xd',
        p_assignments: [{ registration_id: 'reg-xd-2', pairing_tier: 'FD' }],
      });
    });

    // List view exposes both Nam and Nữ tracks cleanly grouped by tier or A–Z.
    fireEvent.click(screen.getByRole('button', { name: 'Danh sách' }));
    const thanhListGroup = screen.getByRole('group', { name: 'Chọn giỏ trình cho Thạnh' });
    expect(within(thanhListGroup).getByRole('button', { name: 'Nam A' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(within(thanhListGroup).getByRole('button', { name: 'Nữ D' })).toHaveAttribute(
      'aria-pressed',
      'false'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Tên A–Z' }));
    expect(screen.getByRole('button', { name: 'Tên A–Z' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('edits a registered athlete/team via update_vt_registration RPC and refreshes row display', async () => {
    render(<RegistrationsPage />);

    const editBtn = await screen.findByRole('button', {
      name: 'Sửa Nguyễn Minh / Trần Hoàng',
    });
    fireEvent.click(editBtn);

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText(/Họ tên VĐV 1/i)).toHaveValue('Nguyễn Minh');
    expect(within(dialog).getByLabelText(/Họ tên VĐV 2/i)).toHaveValue('Trần Hoàng');
    expect(within(dialog).getByLabelText('Câu lạc bộ')).toHaveValue('CLB Sao Mai');
    expect(within(dialog).getByLabelText('Số điện thoại liên hệ')).toHaveValue('0901234567');

    fireEvent.change(within(dialog).getByLabelText(/Họ tên VĐV 1/i), {
      target: { value: 'Nguyễn Minh Tân' },
    });
    fireEvent.change(within(dialog).getByLabelText(/Họ tên VĐV 2/i), {
      target: { value: 'Trần Hoàng Sơn' },
    });
    fireEvent.change(within(dialog).getByLabelText('Câu lạc bộ'), {
      target: { value: 'CLB VT' },
    });

    const updatedRow = {
      ...buildPendingRegistration(),
      partner_name: 'Trần Hoàng Sơn',
      team_name: 'Nguyễn Minh Tân / Trần Hoàng Sơn',
      club: 'CLB VT',
      athlete: {
        ...buildPendingRegistration().athlete,
        full_name: 'Nguyễn Minh Tân',
        display_name: 'Nguyễn Minh Tân',
        club: 'CLB VT',
      },
      partner: {
        ...buildPendingRegistration().partner,
        full_name: 'Trần Hoàng Sơn',
        display_name: 'Trần Hoàng Sơn',
        club: 'CLB VT',
      },
    };
    mocks.registrationsResult = { data: [updatedRow], error: null };
    mocks.rpc.mockResolvedValueOnce({
      data: {
        success: true,
        registration_id: 'reg-101',
        entry_id: null,
        team_name: 'Nguyễn Minh Tân / Trần Hoàng Sơn',
      },
      error: null,
    });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu thay đổi' }));

    await waitFor(() => {
      expect(mocks.rpc).toHaveBeenCalledWith('update_vt_registration', {
        p_registration: 'reg-101',
        p_athlete_name: 'Nguyễn Minh Tân',
        p_partner_name: 'Trần Hoàng Sơn',
        p_club: 'CLB VT',
        p_phone: '0901234567',
        p_event_id: 'ev-md',
        p_pairing_tier: null,
        p_admin_notes: null,
      });
    });

    expect(await screen.findByText('Nguyễn Minh Tân / Trần Hoàng Sơn')).toBeInTheDocument();
  });

  it('deletes a registration with confirmation and surfaces DRAW_LOCKED cleanly if draw exists', async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: null,
      error: { message: 'DRAW_LOCKED' },
    });

    render(<RegistrationsPage />);

    const deleteBtn = await screen.findByRole('button', {
      name: 'Xóa Nguyễn Minh / Trần Hoàng',
    });
    fireEvent.click(deleteBtn);

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Nguyễn Minh / Trần Hoàng')).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Xóa VĐV / Hồ sơ' }));

    expect(
      await within(dialog).findByText(/Nội dung này đã bốc thăm xếp lịch/i)
    ).toBeInTheDocument();
    expect(screen.getAllByText('Nguyễn Minh / Trần Hoàng').length).toBeGreaterThanOrEqual(1);

    mocks.registrationsResult = { data: [], error: null };
    mocks.rpc.mockResolvedValueOnce({
      data: {
        success: true,
        deleted_id: 'reg-101',
        unpaired_entry_id: null,
      },
      error: null,
    });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Xóa VĐV / Hồ sơ' }));

    await waitFor(() => {
      expect(mocks.rpc).toHaveBeenLastCalledWith('delete_vt_registration', {
        p_registration: 'reg-101',
      });
    });

    expect(
      await screen.findByText('Giải đấu chưa ghi nhận hồ sơ đăng ký nào.')
    ).toBeInTheDocument();
  });
});
