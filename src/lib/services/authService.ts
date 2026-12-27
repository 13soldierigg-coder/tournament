import { authMessage, profileFields } from '@/lib/account';
import { clearAllCourtPinSessions, saveCourtPinSession } from '@/lib/courtPinSession';
import { UserProfile, UserRole, AuthSession, RegisterOrganizerData } from '@/types/auth';
import { isSupabaseConfigured } from './tournamentService';
import { createClient } from '@/lib/supabase/client';

const AUTH_STORAGE_KEY = 'badminton_auth_session';

/**
 * Demo identities are deliberately opt-in. They must never be available just
 * because a browser is running a production bundle with a failed API request.
 */
export function isDemoAuthEnabled(): boolean {
  return process.env.NODE_ENV === 'test' || process.env.NEXT_PUBLIC_ENABLE_DEMO_AUTH === 'true';
}

export const DEMO_ACCOUNTS: UserProfile[] = [
  {
    id: 'user-org-001',
    email: 'btc@badminton.vn',
    fullName: 'Nguyễn Văn Hùng',
    role: 'organizer',
    clubName: 'CLB Cầu Lông Đống Đa - Hà Nội',
    phoneNumber: '0912345678',
    avatarUrl:
      'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=100&auto=format&fit=crop&q=80',
    createdAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'user-ref-001',
    email: 'referee@bwf.org',
    fullName: 'Trần Đình Toàn',
    role: 'referee',
    clubName: 'Tổ Trọng Tài Quốc Gia',
    assignedCourts: [1, 2, 3, 4],
    phoneNumber: '0987654321',
    avatarUrl:
      'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=100&auto=format&fit=crop&q=80',
    createdAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'user-adm-001',
    email: 'admin@badminton.vn',
    fullName: 'Ban Quản Trị Hệ Thống',
    role: 'admin',
    clubName: 'Badminton Platform Operations',
    phoneNumber: '0900000000',
    avatarUrl:
      'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=100&auto=format&fit=crop&q=80',
    createdAt: '2026-01-01T00:00:00Z',
  },
];

let inMemorySession: AuthSession | null = null;
const authListeners: Array<(session: AuthSession | null) => void> = [];

function notifyListeners(session: AuthSession | null) {
  authListeners.forEach((listener) => {
    try {
      listener(session);
    } catch (err) {
      console.error('Auth listener error:', err);
    }
  });
}

/**
 * Lấy session hiện tại từ memory hoặc localStorage
 */
export function getCurrentSession(): AuthSession | null {
  if (!isDemoAuthEnabled()) {
    return inMemorySession;
  }
  if (typeof window !== 'undefined') {
    try {
      const stored = localStorage.getItem(AUTH_STORAGE_KEY);
      if (stored) {
        const session = JSON.parse(stored) as AuthSession;
        if (session.expiresAt > Date.now()) {
          inMemorySession = session;
          return session;
        } else {
          localStorage.removeItem(AUTH_STORAGE_KEY);
          inMemorySession = null;
        }
      }
    } catch {
      // ignore parsing errors
    }
  }
  return inMemorySession;
}

/**
 * Lấy User Profile đang đăng nhập
 */
export function getCurrentUser(): UserProfile | null {
  const session = getCurrentSession();
  return session ? session.user : null;
}

/**
 * Lưu phiên đăng nhập
 */
function setSession(user: UserProfile, customToken?: string): AuthSession {
  const session: AuthSession = {
    user,
    token: customToken || `token_${user.id}_${Date.now()}`,
    expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000, // 7 days
  };

  inMemorySession = session;

  if (typeof window !== 'undefined' && isDemoAuthEnabled()) {
    try {
      localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(session));
      // Ghi cookie cơ bản để SSR / Middleware nhận diện
      document.cookie = `auth_role=${user.role}; path=/; max-age=${7 * 86400}; SameSite=Lax`;
    } catch {
      // ignore
    }
  }

  notifyListeners(session);
  return session;
}

/**
 * Đăng nhập nhanh bằng vai trò mẫu (Dành riêng cho Môi trường Test / Dev)
 */
export function signInWithQuickRole(role: UserRole): AuthSession {
  if (!isDemoAuthEnabled()) {
    throw new Error('Demo authentication is disabled');
  }
  const account = DEMO_ACCOUNTS.find((acc) => acc.role === role) || DEMO_ACCOUNTS[0];
  return setSession(account);
}

/**
 * Đăng nhập bằng Email và Mật khẩu (Supabase Auth kết hợp Fallback)
 */
export async function signInWithEmail(
  email: string,
  password?: string
): Promise<{ success: boolean; session?: AuthSession; error?: string }> {
  const normalized = email.trim().toLowerCase();

  // A configured Supabase project is authoritative: never fall back to a
  // browser-controlled demo account after a real login attempt fails.
  if (isSupabaseConfigured()) {
    if (!password) {
      return { success: false, error: 'Vui lòng nhập mật khẩu' };
    }
    try {
      const supabase = createClient();
      const { data, error } = await supabase.auth.signInWithPassword({
        email: normalized,
        password,
      });

      if (!error && data?.user) {
        const meta = profileFields(data.user.user_metadata);
        const role: UserRole = (data.user.app_metadata?.role as UserRole) || 'athlete';

        let fullName = meta.full_name || meta.name || normalized.split('@')[0];
        let clubName = meta.club_name || '';
        let phoneNumber = meta.phone || data.user.phone || '';
        let avatarUrl = meta.avatar_url;

        // Truy vấn bảng tương ứng để lấy thông tin hồ sơ chi tiết
        if (role === 'organizer') {
          const { data: orgData } = await (supabase.from('organizers') as any)
            .select('*')
            .eq('user_id', data.user.id)
            .maybeSingle();
          if (orgData) {
            fullName = orgData.name || fullName;
            clubName = orgData.description || clubName;
            phoneNumber = orgData.contact_phone || phoneNumber;
            avatarUrl = orgData.logo_url || avatarUrl;
          }
        } else if (role === 'athlete') {
          const { data: athData } = await (supabase.from('athletes') as any)
            .select('*')
            .eq('user_id', data.user.id)
            .maybeSingle();
          if (athData) {
            fullName = athData.full_name || fullName;
            clubName = athData.club || clubName;
            phoneNumber = athData.phone || phoneNumber;
            avatarUrl = athData.avatar_url || avatarUrl;
          }
        }

        const userProfile: UserProfile = {
          id: data.user.id,
          email: data.user.email || normalized,
          fullName,
          role,
          clubName,
          phoneNumber,
          avatarUrl,
          createdAt: data.user.created_at,
        };

        const session = setSession(userProfile, data.session?.access_token);
        return { success: true, session };
      }
      return { success: false, error: authMessage(error) };
    } catch (err) {
      return { success: false, error: 'Không thể kết nối dịch vụ đăng nhập' };
    }
  }

  if (!isDemoAuthEnabled()) {
    return { success: false, error: 'Dịch vụ đăng nhập chưa được cấu hình' };
  }

  // 2. Kiểm tra trong danh sách demo accounts (cho Dev/Test)
  const matched = DEMO_ACCOUNTS.find((acc) => acc.email.toLowerCase() === normalized);
  if (matched) {
    const session = setSession(matched);
    return { success: true, session };
  }

  // 3. Kiểm tra tài khoản tự đăng ký lưu trong localStorage (Offline Fallback)
  if (typeof window !== 'undefined') {
    try {
      const registeredUsersStr = localStorage.getItem('badminton_registered_users');
      if (registeredUsersStr) {
        const users = JSON.parse(registeredUsersStr) as UserProfile[];
        const user = users.find((u) => u.email.toLowerCase() === normalized);
        if (user) {
          const session = setSession(user);
          return { success: true, session };
        }
      }
    } catch {
      // ignore
    }
  }

  // 4. Demo-only convenience identity
  if (normalized.includes('@') && !password) {
    const newUser: UserProfile = {
      id: `user_${Date.now()}`,
      email: normalized,
      fullName: normalized.split('@')[0],
      role: 'organizer',
      clubName: 'Câu Lạc Bộ Cầu Lông',
      createdAt: new Date().toISOString(),
    };
    const session = setSession(newUser);
    return { success: true, session };
  }

  return { success: false, error: 'Email hoặc mật khẩu không chính xác' };
}

/**
 * Đăng ký tài khoản Ban Tổ Chức mới (Supabase Auth kết hợp Fallback)
 */
export async function signUpOrganizer(
  data: RegisterOrganizerData
): Promise<{ success: boolean; session?: AuthSession; error?: string; pendingApproval?: boolean }> {
  if (!data.email || !data.email.includes('@')) {
    return { success: false, error: 'Vui lòng cung cấp email hợp lệ' };
  }
  if (!data.fullName.trim()) {
    return { success: false, error: 'Vui lòng nhập họ và tên người đại diện' };
  }

  const normalizedEmail = data.email.trim().toLowerCase();
  const normalizedName = data.fullName.trim();
  const normalizedClub = data.clubName?.trim() || 'CLB Cầu Lông Phong Trào';
  const normalizedPhone = data.phoneNumber?.trim() || '';

  // 1. Nếu có Supabase, tạo tài khoản thật. Role is intentionally NOT sent in
  // user_metadata: users can edit it themselves. Organizer access is provisioned
  // only by trusted backend code into app_metadata after approval.
  if (isSupabaseConfigured()) {
    if (!data.password || data.password.length < 12) {
      return { success: false, error: 'Mật khẩu phải có ít nhất 12 ký tự' };
    }
    try {
      const supabase = createClient();
      const { data: authData, error } = await supabase.auth.signUp({
        email: normalizedEmail,
        password: data.password,
        options: {
          emailRedirectTo: window.location.origin + '/auth/callback',
          data: {
            request_organizer: true,
            full_name: normalizedName,
            club_name: normalizedClub,
            phone: normalizedPhone,
          },
        },
      });

      if (error) {
        return { success: false, error: authMessage(error) };
      }

      if (authData?.user) {
        return { success: true, pendingApproval: true };
      }
    } catch {
      return { success: false, error: 'Không thể kết nối dịch vụ đăng ký' };
    }
  }

  if (!isDemoAuthEnabled()) {
    return { success: false, error: 'Dịch vụ đăng ký chưa được cấu hình' };
  }

  // 2. Offline Fallback
  const newUser: UserProfile = {
    id: `user_org_${Date.now()}`,
    email: normalizedEmail,
    fullName: normalizedName,
    role: 'organizer',
    clubName: normalizedClub,
    phoneNumber: normalizedPhone,
    createdAt: new Date().toISOString(),
  };

  if (typeof window !== 'undefined') {
    try {
      const existing = localStorage.getItem('badminton_registered_users');
      const users: UserProfile[] = existing ? JSON.parse(existing) : [];
      users.push(newUser);
      localStorage.setItem('badminton_registered_users', JSON.stringify(users));
    } catch {
      // ignore
    }
  }

  const session = setSession(newUser);
  return { success: true, session };
}

export interface CourtPinLoginResult {
  success: boolean;
  session?: AuthSession;
  error?: string;
  tournamentId?: string;
  tournamentSlug?: string;
  tournamentName?: string;
  courtNumber?: number;
  courtsCount?: number;
  refereeName?: string;
}

/**
 * Đăng nhập cho Trọng tài qua Mã PIN sân (RPC kết hợp Fallback an toàn)
 */
export async function signInWithCourtPinAsync(
  courtNumber: number,
  pin: string,
  tournamentId?: string
): Promise<CourtPinLoginResult> {
  const trimmedPin = pin.trim();

  // 1. Kiểm tra qua Supabase RPC verify_court_pin
  if (isSupabaseConfigured()) {
    try {
      const supabase = createClient();
      const { data, error } = await (supabase.rpc as any)('verify_court_pin', {
        p_court_number: courtNumber,
        p_pin: trimmedPin,
        p_tournament_id: tournamentId || null,
      });

      if (!error && data?.success) {
        const resolvedCourt = Number(data.courtNumber || courtNumber);
        const resolvedRefName = String(data.refereeName || `Trọng Tài Sân ${resolvedCourt}`);
        const refereeUser: UserProfile = {
          id: `referee_court_${resolvedCourt}`,
          email: `court${resolvedCourt}@referee.badminton.vn`,
          fullName: resolvedRefName,
          role: 'referee',
          clubName: data.tournamentName || 'Ban Trọng Tài Điều Hành',
          assignedCourts: [resolvedCourt],
          createdAt: new Date().toISOString(),
        };
        if (data.tournamentId && data.tournamentSlug) {
          saveCourtPinSession({
            tournamentId: String(data.tournamentId),
            tournamentSlug: String(data.tournamentSlug),
            tournamentName: String(data.tournamentName || ''),
            courtNumber: resolvedCourt,
            courtsCount: data.courtsCount ? Number(data.courtsCount) : undefined,
            pin: trimmedPin,
            refereeName: resolvedRefName,
          });
        }
        const session = setSession(refereeUser);
        return {
          success: true,
          session,
          tournamentId: data.tournamentId ? String(data.tournamentId) : undefined,
          tournamentSlug: data.tournamentSlug ? String(data.tournamentSlug) : undefined,
          tournamentName: data.tournamentName ? String(data.tournamentName) : undefined,
          courtNumber: resolvedCourt,
          courtsCount: data.courtsCount ? Number(data.courtsCount) : undefined,
          refereeName: resolvedRefName,
        };
      }
      return {
        success: false,
        error: data?.message || error?.message || 'Mã PIN sân không chính xác',
      };
    } catch {
      return { success: false, error: 'Không thể kết nối dịch vụ xác thực PIN' };
    }
  }

  if (!isDemoAuthEnabled()) {
    return { success: false, error: 'Dịch vụ xác thực PIN chưa được cấu hình' };
  }

  // 2. Mã PIN mặc định cho sân đấu mẫu (1234 hoặc 8888)
  if (trimmedPin === '1234' || trimmedPin === '8888') {
    const refereeUser: UserProfile = {
      id: `referee_court_${courtNumber}`,
      email: `court${courtNumber}@referee.badminton.vn`,
      fullName: `Trọng Tài Sân ${courtNumber}`,
      role: 'referee',
      clubName: 'Ban Trọng Tài Điều Hành',
      assignedCourts: [courtNumber],
      createdAt: new Date().toISOString(),
    };
    const session = setSession(refereeUser);
    return { success: true, session };
  }

  return { success: false, error: 'Mã PIN sân không đúng' };
}

/**
 * Đăng nhập đồng bộ cho Trọng tài qua Mã PIN sân (cho UI đồng bộ và test)
 */
export function signInWithCourtPin(
  courtNumber: number,
  pin: string
): { success: boolean; session?: AuthSession; error?: string } {
  if (!isDemoAuthEnabled()) {
    return { success: false, error: 'Vui lòng dùng xác thực PIN trực tuyến' };
  }
  const trimmedPin = pin.trim();
  // Mã PIN hợp lệ được cấu hình
  if (trimmedPin === '1234' || trimmedPin === '8888') {
    const refereeUser: UserProfile = {
      id: `referee_court_${courtNumber}`,
      email: `court${courtNumber}@referee.badminton.vn`,
      fullName: `Trọng Tài Sân ${courtNumber}`,
      role: 'referee',
      clubName: 'Ban Trọng Tài Điều Hành',
      assignedCourts: [courtNumber],
      createdAt: new Date().toISOString(),
    };
    const session = setSession(refereeUser);
    return { success: true, session };
  }
  return { success: false, error: 'Mã PIN sân không đúng' };
}

/**
 * Đăng xuất
 */
export function signOut(): void {
  clearAllCourtPinSessions();
  if (isSupabaseConfigured()) {
    try {
      createClient()
        .auth.signOut()
        .catch((err) => {
          console.warn('Supabase signOut note:', err);
        });
    } catch {
      // ignore
    }
  }
  inMemorySession = null;
  if (typeof window !== 'undefined' && isDemoAuthEnabled()) {
    try {
      localStorage.removeItem(AUTH_STORAGE_KEY);
      document.cookie = 'auth_role=; path=/; max-age=0; SameSite=Lax';
    } catch {
      // ignore
    }
  }
  notifyListeners(null);
}

/**
 * Đăng ký lắng nghe sự thay đổi trạng thái đăng nhập
 */
export function subscribeToAuthState(callback: (session: AuthSession | null) => void): () => void {
  authListeners.push(callback);
  return () => {
    const idx = authListeners.indexOf(callback);
    if (idx !== -1) {
      authListeners.splice(idx, 1);
    }
  };
}
