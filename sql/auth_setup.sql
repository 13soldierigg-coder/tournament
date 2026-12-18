-- ==============================================================================
-- BADMINTON TOURNAMENT PLATFORM — SUPABASE AUTH & SECURITY SETUP
-- 1. Bảng mã PIN sân đấu cho Trọng tài (court_pins)
-- 2. Hàm RPC xác thực mã PIN sân an toàn (verify_court_pin)
-- 3. Trigger tự động đồng bộ tài khoản từ auth.users sang athletes / organizers
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ==============================================================================
-- 1. BẢNG COURT_PINS (MÃ PIN TRỌNG TÀI THEO TỪNG SÂN)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS court_pins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id UUID REFERENCES tournaments(id) ON DELETE CASCADE,
  court_number INT NOT NULL,
  pin_hash TEXT NOT NULL,
  assigned_referee_name TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (tournament_id, court_number)
);

CREATE INDEX IF NOT EXISTS idx_court_pins_tournament ON court_pins(tournament_id, court_number);

-- Bật RLS
ALTER TABLE court_pins ENABLE ROW LEVEL SECURITY;

-- BTC quản lý mã PIN các sân của giải mình
DROP POLICY IF EXISTS "Organizers manage court pins" ON court_pins;
CREATE POLICY "Organizers manage court pins" ON court_pins FOR ALL
  USING (
    tournament_id IN (
      SELECT id FROM tournaments 
      WHERE organizer_id IN (SELECT id FROM organizers WHERE user_id = auth.uid())
    )
  )
  WITH CHECK (
    tournament_id IN (
      SELECT id FROM tournaments 
      WHERE organizer_id IN (SELECT id FROM organizers WHERE user_id = auth.uid())
    )
  );

-- PIN hashes must never be readable through PostgREST. Verification is performed
-- only inside the SECURITY DEFINER RPC below.
DROP POLICY IF EXISTS "Public can verify pins through RPC" ON court_pins;

-- ==============================================================================
-- 2. RPC XÁC THỰC MÃ PIN SÂN (VERIFY_COURT_PIN)
-- ==============================================================================
CREATE OR REPLACE FUNCTION verify_court_pin(
  p_court_number INT,
  p_pin TEXT,
  p_tournament_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_record RECORD;
  v_tournament_id UUID := p_tournament_id;
  v_is_valid BOOLEAN := false;
BEGIN
  -- Nếu không truyền tournament_id cụ thể, tìm giải đang diễn ra gần nhất
  IF v_tournament_id IS NULL THEN
    SELECT id INTO v_tournament_id
    FROM tournaments
    WHERE status IN ('in_progress', 'registration_closed')
    ORDER BY start_date DESC
    LIMIT 1;
  END IF;

  -- Tìm cấu hình mã PIN của sân
  SELECT cp.id, cp.tournament_id, cp.court_number, cp.pin_hash, cp.assigned_referee_name, t.name as tournament_name
  INTO v_record
  FROM court_pins cp
  JOIN tournaments t ON t.id = cp.tournament_id
  WHERE cp.court_number = p_court_number
    AND (v_tournament_id IS NULL OR cp.tournament_id = v_tournament_id)
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'PIN_NOT_FOUND',
      'message', 'Không tìm thấy cấu hình mã PIN cho sân ' || p_court_number
    );
  END IF;

  -- Only bcrypt/pgcrypto hashes are accepted; plaintext PIN storage is rejected.
  IF v_record.pin_hash = crypt(p_pin, v_record.pin_hash) THEN
    v_is_valid := true;
  END IF;

  IF v_is_valid THEN
    RETURN jsonb_build_object(
      'success', true,
      'tournamentId', v_record.tournament_id,
      'tournamentName', v_record.tournament_name,
      'courtNumber', v_record.court_number,
      'refereeName', COALESCE(v_record.assigned_referee_name, 'Trọng Tài Sân ' || v_record.court_number),
      'role', 'referee'
    );
  ELSE
    RETURN jsonb_build_object(
      'success', false,
      'code', 'INVALID_PIN',
      'message', 'Mã PIN sân không chính xác'
    );
  END IF;
END;
$$;

-- ==============================================================================
-- 3. TRIGGER ĐỒNG BỘ USER MỚI TỪ SUPABASE AUTH
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role TEXT;
  v_full_name TEXT;
  v_phone TEXT;
  v_club_name TEXT;
BEGIN
  -- raw_user_meta_data is user-controlled. Privileged roles may only be set by
  -- a trusted server through Supabase app_metadata.
  v_role := COALESCE(new.raw_app_meta_data->>'role', 'athlete');
  v_full_name := COALESCE(
    new.raw_user_meta_data->>'full_name',
    new.raw_user_meta_data->>'name',
    split_part(new.email, '@', 1)
  );
  v_phone := new.raw_user_meta_data->>'phone';
  v_club_name := new.raw_user_meta_data->>'club_name';

  -- Phân loại tạo profile tương ứng
  IF v_role = 'organizer' THEN
    INSERT INTO public.organizers (
      user_id,
      name,
      contact_email,
      contact_phone,
      description,
      verified
    )
    VALUES (
      new.id,
      v_full_name,
      new.email,
      v_phone,
      v_club_name,
      false
    )
    ON CONFLICT (user_id) DO UPDATE SET
      name = EXCLUDED.name,
      contact_email = EXCLUDED.contact_email,
      contact_phone = COALESCE(EXCLUDED.contact_phone, organizers.contact_phone);
  ELSE
    INSERT INTO public.athletes (
      user_id,
      full_name,
      display_name,
      email,
      phone,
      club
    )
    VALUES (
      new.id,
      v_full_name,
      v_full_name,
      new.email,
      v_phone,
      v_club_name
    )
    ON CONFLICT (user_id) DO UPDATE SET
      full_name = EXCLUDED.full_name,
      email = EXCLUDED.email,
      phone = COALESCE(EXCLUDED.phone, athletes.phone);
  END IF;

  RETURN new;
END;
$$;

-- Function privileges are explicit. The PIN endpoint remains callable before a
-- user session exists, but table reads stay denied and production should apply
-- rate limiting at the Edge Function/WAF layer.
REVOKE ALL ON FUNCTION public.verify_court_pin(INT, TEXT, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_court_pin(INT, TEXT, UUID) TO anon, authenticated;

-- Gắn trigger vào bảng auth.users
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
