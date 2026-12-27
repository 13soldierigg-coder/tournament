// ==============================================================================
// BADMINTON TOURNAMENT PLATFORM — DATABASE TYPES (16 TABLES)
// Corresponds directly to sql/schema.sql
// ==============================================================================

export type SportType = 'badminton';

export type TournamentStatus =
  'draft' | 'registration_open' | 'registration_closed' | 'in_progress' | 'completed' | 'archived';

export type EventType = 'ms' | 'ws' | 'md' | 'wd' | 'xd';
export type EventFormat = 'group' | 'knockout' | 'group_knockout';

export type RegistrationStatus = 'pending' | 'approved' | 'rejected' | 'withdrawn' | 'waitlisted';

export type PaymentStatus = 'unpaid' | 'paid' | 'refunded' | 'waived';

export type EntryStatus = 'confirmed' | 'withdrawn' | 'disqualified';

export type MatchStage = 'group' | 'knockout';

export type MatchStatus =
  | 'pending'
  | 'ready'
  | 'called'
  | 'on_court'
  | 'in_progress'
  | 'completed'
  | 'walkover'
  | 'retired'
  | 'cancelled';

export type MatchResultType = 'normal' | 'walkover' | 'retired' | 'bye';

export type AthleteSkillLevel = 'beginner' | 'intermediate' | 'advanced' | 'professional';
export type Gender = 'male' | 'female';

// 1. ATHLETES
export type Athlete = {
  id: string;
  user_id: string | null;
  full_name: string;
  display_name: string | null;
  email: string | null;
  phone: string | null;
  date_of_birth: string | null;
  gender: Gender | null;
  avatar_url: string | null;
  club: string | null;
  skill_level: AthleteSkillLevel;
  bio: string | null;
  city: string | null;
  created_at: string;
  updated_at: string;
};

// 2. ORGANIZERS
export type Organizer = {
  id: string;
  user_id: string | null;
  name: string;
  logo_url: string | null;
  description: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  website: string | null;
  verified: boolean;
  created_at: string;
};

// 3. TOURNAMENTS
export type Tournament = {
  id: string;
  organizer_id: string | null;
  name: string;
  slug: string;
  sport_type: SportType;
  description: string | null;
  venue: string | null;
  address: string | null;
  banner_url: string | null;
  start_date: string;
  end_date: string;
  registration_deadline: string | null;
  entry_fee: number;
  is_public: boolean;
  status: TournamentStatus;
  rules_config: Record<string, unknown>;
  timezone: string;
  created_at: string;
  updated_at: string;
};

// 4. TOURNAMENT_EVENTS
export type TournamentEvent = {
  id: string;
  tournament_id: string;
  name: string;
  event_type: EventType;
  format: EventFormat;
  max_entries: number;
  registration_fee: number;
  stage_configs: Record<string, unknown>;
  created_at: string;
};

// 5. TOURNAMENT_REGISTRATIONS
export type TournamentRegistration = {
  id: string;
  tournament_id: string;
  event_id: string;
  athlete_id: string;
  partner_id: string | null;
  partner_name: string | null;
  partner_confirmed_at: string | null;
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
  reviewed_by: string | null;
};

// 6. PARTNER_INVITES
export type PartnerInvite = {
  id: string;
  registration_id: string;
  token_hash: string;
  expires_at: string;
  accepted_at: string | null;
  accepted_by: string | null;
  created_at: string;
};

// 7. PAYMENT_PROOFS
export type PaymentProof = {
  id: string;
  registration_id: string;
  storage_path: string;
  submitted_by: string;
  verified_at: string | null;
  rejected_at: string | null;
  verified_by: string | null;
  created_at: string;
};

// 8. TOURNAMENT_ENTRIES
export type TournamentEntry = {
  id: string;
  tournament_id: string;
  event_id: string;
  registration_id: string | null;
  name: string;
  is_seeded: boolean;
  seed_number: number;
  club: string | null;
  status: EntryStatus;
  created_at: string;
};

// 9. TOURNAMENT_ENTRY_MEMBERS
export type TournamentEntryMember = {
  entry_id: string;
  athlete_id: string;
  member_order: 1 | 2;
};

// 10. TOURNAMENT_GROUPS
export type TournamentGroup = {
  id: string;
  tournament_id: string;
  event_id: string;
  group_name: string;
};

// 11. TOURNAMENT_GROUP_MEMBERS
export type TournamentGroupMember = {
  id: string;
  group_id: string;
  entry_id: string;
  seed_in_group: number;
};

// GameScore structure inside game_scores JSONB
export type GameScore = {
  scoreA: number;
  scoreB: number;
};

// 12. TOURNAMENT_MATCHES
export type TournamentMatch = {
  id: string;
  tournament_id: string;
  event_id: string;
  group_id: string | null;
  entry1_id: string | null;
  entry2_id: string | null;
  winner_id: string | null;
  score: string | null;
  stage: MatchStage;
  round: number;
  round_name: string | null;
  bracket_round: number | null;
  bracket_position: number;
  match_number: number;
  sets_a: number;
  sets_b: number;
  points_a: number;
  points_b: number;
  game_scores: GameScore[];
  match_time: string | null;
  court_info: string | null;
  status: MatchStatus;
  result_type: MatchResultType;
  placeholder_entry1: string | null;
  placeholder_entry2: string | null;
  notes: string | null;
  version: number;
  result_request_id: string | null;
  updated_at: string;
};

// 13. NOTIFICATIONS
export type Notification = {
  id: string;
  user_id: string;
  type: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  is_read: boolean;
  created_at: string;
};

// 14. ATHLETE_STATS
export type AthleteStats = {
  id: string;
  athlete_id: string;
  tournament_id: string;
  event_id: string;
  final_ranking: string | null;
  matches_played: number;
  matches_won: number;
  games_won: number;
  games_lost: number;
  points_won: number;
  points_lost: number;
  created_at: string;
};

// 15. ACTIVITY_LOGS
export type ActivityLog = {
  id: string;
  user_id: string | null;
  tournament_id: string | null;
  action: string;
  details: Record<string, unknown>;
  created_at: string;
};

// 16. SYSTEM_SETTINGS
export type SystemSetting = {
  key: string;
  value: Record<string, unknown>;
  updated_at: string;
};

export type Database = {
  public: {
    Tables: {
      vt_referees: {
        Row: { court: number; tournament_id: string; user_id: string };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      athletes: {
        Row: Athlete;
        Insert: Partial<Athlete>;
        Update: Partial<Athlete>;
        Relationships: [];
      };
      organizers: {
        Row: Organizer;
        Insert: Partial<Organizer>;
        Update: Partial<Organizer>;
        Relationships: [];
      };
      tournaments: {
        Row: Tournament;
        Insert: Partial<Tournament>;
        Update: Partial<Tournament>;
        Relationships: [
          {
            foreignKeyName: 'tournaments_organizer_id_fkey';
            columns: ['organizer_id'];
            isOneToOne: false;
            referencedRelation: 'organizers';
            referencedColumns: ['id'];
          },
        ];
      };
      tournament_events: {
        Row: TournamentEvent;
        Insert: Partial<TournamentEvent>;
        Update: Partial<TournamentEvent>;
        Relationships: [
          {
            foreignKeyName: 'tournament_events_tournament_id_fkey';
            columns: ['tournament_id'];
            isOneToOne: false;
            referencedRelation: 'tournaments';
            referencedColumns: ['id'];
          },
        ];
      };
      tournament_registrations: {
        Row: TournamentRegistration;
        Insert: Partial<TournamentRegistration>;
        Update: Partial<TournamentRegistration>;
        Relationships: [
          {
            foreignKeyName: 'tournament_registrations_tournament_id_fkey';
            columns: ['tournament_id'];
            isOneToOne: false;
            referencedRelation: 'tournaments';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'tournament_registrations_event_id_fkey';
            columns: ['event_id'];
            isOneToOne: false;
            referencedRelation: 'tournament_events';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'tournament_registrations_athlete_id_fkey';
            columns: ['athlete_id'];
            isOneToOne: false;
            referencedRelation: 'athletes';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'tournament_registrations_partner_id_fkey';
            columns: ['partner_id'];
            isOneToOne: false;
            referencedRelation: 'athletes';
            referencedColumns: ['id'];
          },
        ];
      };
      partner_invites: {
        Row: PartnerInvite;
        Insert: Partial<PartnerInvite>;
        Update: Partial<PartnerInvite>;
        Relationships: [
          {
            foreignKeyName: 'partner_invites_registration_id_fkey';
            columns: ['registration_id'];
            isOneToOne: false;
            referencedRelation: 'tournament_registrations';
            referencedColumns: ['id'];
          },
        ];
      };
      payment_proofs: {
        Row: PaymentProof;
        Insert: Partial<PaymentProof>;
        Update: Partial<PaymentProof>;
        Relationships: [
          {
            foreignKeyName: 'payment_proofs_registration_id_fkey';
            columns: ['registration_id'];
            isOneToOne: false;
            referencedRelation: 'tournament_registrations';
            referencedColumns: ['id'];
          },
        ];
      };
      tournament_entries: {
        Row: TournamentEntry;
        Insert: Partial<TournamentEntry>;
        Update: Partial<TournamentEntry>;
        Relationships: [
          {
            foreignKeyName: 'tournament_entries_tournament_id_fkey';
            columns: ['tournament_id'];
            isOneToOne: false;
            referencedRelation: 'tournaments';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'tournament_entries_event_id_fkey';
            columns: ['event_id'];
            isOneToOne: false;
            referencedRelation: 'tournament_events';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'tournament_entries_registration_id_fkey';
            columns: ['registration_id'];
            isOneToOne: false;
            referencedRelation: 'tournament_registrations';
            referencedColumns: ['id'];
          },
        ];
      };
      tournament_entry_members: {
        Row: TournamentEntryMember;
        Insert: Partial<TournamentEntryMember>;
        Update: Partial<TournamentEntryMember>;
        Relationships: [
          {
            foreignKeyName: 'tournament_entry_members_entry_id_fkey';
            columns: ['entry_id'];
            isOneToOne: false;
            referencedRelation: 'tournament_entries';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'tournament_entry_members_athlete_id_fkey';
            columns: ['athlete_id'];
            isOneToOne: false;
            referencedRelation: 'athletes';
            referencedColumns: ['id'];
          },
        ];
      };
      tournament_groups: {
        Row: TournamentGroup;
        Insert: Partial<TournamentGroup>;
        Update: Partial<TournamentGroup>;
        Relationships: [];
      };
      tournament_group_members: {
        Row: TournamentGroupMember;
        Insert: Partial<TournamentGroupMember>;
        Update: Partial<TournamentGroupMember>;
        Relationships: [];
      };
      tournament_matches: {
        Row: TournamentMatch;
        Insert: Partial<TournamentMatch>;
        Update: Partial<TournamentMatch>;
        Relationships: [
          {
            foreignKeyName: 'tournament_matches_tournament_id_fkey';
            columns: ['tournament_id'];
            isOneToOne: false;
            referencedRelation: 'tournaments';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'tournament_matches_event_id_fkey';
            columns: ['event_id'];
            isOneToOne: false;
            referencedRelation: 'tournament_events';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'tournament_matches_group_id_fkey';
            columns: ['group_id'];
            isOneToOne: false;
            referencedRelation: 'tournament_groups';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'tournament_matches_entry1_id_fkey';
            columns: ['entry1_id'];
            isOneToOne: false;
            referencedRelation: 'tournament_entries';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'tournament_matches_entry2_id_fkey';
            columns: ['entry2_id'];
            isOneToOne: false;
            referencedRelation: 'tournament_entries';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'tournament_matches_winner_id_fkey';
            columns: ['winner_id'];
            isOneToOne: false;
            referencedRelation: 'tournament_entries';
            referencedColumns: ['id'];
          },
        ];
      };
      notifications: {
        Row: Notification;
        Insert: Partial<Notification>;
        Update: Partial<Notification>;
        Relationships: [];
      };
      athlete_stats: {
        Row: AthleteStats;
        Insert: Partial<AthleteStats>;
        Update: Partial<AthleteStats>;
        Relationships: [];
      };
      activity_logs: {
        Row: ActivityLog;
        Insert: Partial<ActivityLog>;
        Update: Partial<ActivityLog>;
        Relationships: [];
      };
      system_settings: {
        Row: SystemSetting;
        Insert: Partial<SystemSetting>;
        Update: Partial<SystemSetting>;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      vt_account: { Args: Record<string, never>; Returns: import('@/lib/account').AccountData };
      vt_activate_admin: { Args: Record<string, never>; Returns: undefined };
      vt_request_organizer: { Args: { p_club: string }; Returns: undefined };
      vt_review_organizer: {
        Args: { p_request: string; p_approve: boolean; p_reason: string };
        Returns: undefined;
      };
      is_platform_admin: { Args: Record<string, never>; Returns: boolean };
      is_tournament_organizer: {
        Args: { p_tournament_id: string };
        Returns: boolean;
      };
      vt_compete: {
        Args: { p_event: string; p_action: string; p_data: object };
        Returns: undefined;
      };
      batch_schedule_vt_matches: {
        Args: {
          p_tournament: string;
          p_items: { id: string; court: number; time: string; minutes: number }[];
        };
        Returns: {
          success: boolean;
          scheduled_count: number;
        };
      };
      vt_athlete_rankings: {
        Args: Record<string, never>;
        Returns: {
          name: string;
          club: string;
          tournaments: number;
          played: number;
          won: number;
          gold: number;
          silver: number;
          bronze: number;
        }[];
      };
      can_manage_tournament: {
        Args: { p_tournament_id: string };
        Returns: boolean;
      };
      list_public_vt_entries: {
        Args: { p_tournament: string };
        Returns: {
          id: string;
          event_id: string;
          name: string;
          club: string | null;
          entry_kind: 'team' | 'individual';
          gender: 'male' | 'female' | null;
        }[];
      };
      athlete_checkout: {
        Args: {
          p_event: string;
          p_name: string;
          p_phone: string;
          p_club: string;
          p_partner: string | null;
          p_fee: number;
        };
        Returns: {
          id?: string;
          state?: string;
          ref?: string;
          expires?: string | null;
          team?: string;
          fee?: number;
          bank?: Record<string, unknown> | null;
          success?: boolean;
          code?: string;
          message?: string;
        };
      };
      submit_vt_receipt: {
        Args: {
          p_registration: string;
          p_path: string;
        };
        Returns: boolean;
      };
      review_vt_registration: {
        Args: {
          p_registration: string;
          p_paid: boolean;
          p_note?: string | null;
        };
        Returns: {
          success: boolean;
          registration_id: string;
          status: RegistrationStatus;
          payment_status: PaymentStatus;
          entry_id: string | null;
          reviewed_at: string;
          admin_notes: string | null;
        };
      };
      add_manual_vt_entries: {
        Args: {
          p_event: string;
          p_entries: {
            athlete_name: string;
            partner_name?: string | null;
            club?: string | null;
            phone?: string | null;
            pairing_tier?: string | null;
          }[];
          p_settlement?: 'paid' | 'waived' | 'pending';
          p_note?: string | null;
        };
        Returns: {
          success: boolean;
          inserted_count: number;
          status: RegistrationStatus;
          payment_status: PaymentStatus;
          registration_ids: string[];
        };
      };
      confirm_manual_vt_registration: {
        Args: {
          p_registration: string;
          p_approve: boolean;
          p_waive?: boolean;
          p_note?: string | null;
        };
        Returns: {
          success: boolean;
          registration_id: string;
          status: RegistrationStatus;
          payment_status: PaymentStatus;
          entry_id: string | null;
          reviewed_at: string;
          admin_notes: string | null;
        };
      };
      update_vt_registration: {
        Args: {
          p_registration: string;
          p_athlete_name: string;
          p_partner_name?: string | null;
          p_club?: string | null;
          p_phone?: string | null;
          p_event_id?: string | null;
          p_pairing_tier?: string | null;
          p_admin_notes?: string | null;
        };
        Returns: {
          success: boolean;
          registration_id: string;
          entry_id: string | null;
          team_name: string;
        };
      };
      delete_vt_registration: {
        Args: {
          p_registration: string;
        };
        Returns: {
          success: boolean;
          deleted_id: string;
          unpaired_entry_id: string | null;
        };
      };
      hold_registration_slot: {
        Args: {
          p_tournament_id: string;
          p_event_id: string;
          p_athlete_id: string;
          p_partner_id?: string | null;
          p_partner_name?: string | null;
          p_team_name?: string;
          p_club?: string | null;
          p_payment_amount?: number;
        };
        Returns: {
          success: boolean;
          code?: string;
          message: string;
          registration_id?: string;
          expires_at?: string;
          remaining_slots?: number;
        };
      };
      record_match_point: {
        Args: {
          p_match_id: string;
          p_point_to_team: 'a' | 'b';
          p_expected_version: number;
          p_actor_id?: string | null;
        };
        Returns: {
          success: boolean;
          code?: string;
          version?: number;
          points_a?: number;
          points_b?: number;
          sets_a?: number;
          sets_b?: number;
          game_scores?: GameScore[];
          is_set_won?: boolean;
          is_match_finished?: boolean;
          winner_id?: string | null;
          winner_team?: 'a' | 'b' | null;
          message?: string;
        };
      };
      finalize_match_result: {
        Args: {
          p_match_id: string;
          p_winner_id: string;
          p_notes?: string | null;
          p_actor_id?: string | null;
        };
        Returns: {
          success: boolean;
          code?: string;
          match_id?: string;
          status?: string;
          version?: number;
        };
      };
      configure_event_pairing: {
        Args: {
          p_event: string;
          p_pairing_mode: 'fixed_pair' | 'draw_tiered';
          p_pairing_preset?: string;
          p_avoid_same_club?: boolean;
        };
        Returns: {
          success: boolean;
          stage_configs: Record<string, unknown>;
        };
      };
      update_registration_tiers: {
        Args: {
          p_event: string;
          p_assignments: { registration_id: string; pairing_tier: string | null }[];
        };
        Returns: {
          success: boolean;
          updated_count: number;
        };
      };
      commit_tiered_pairs: {
        Args: {
          p_event: string;
          p_pairs: { reg1_id: string; reg2_id: string }[];
        };
        Returns: {
          success: boolean;
          pairs_created: number;
        };
      };
      reset_tiered_pairs: {
        Args: {
          p_event: string;
        };
        Returns: {
          success: boolean;
        };
      };
      reset_vt_competition_draw: {
        Args: {
          p_tournament: string;
          p_event?: string | null;
          p_unpair_tiered?: boolean;
        };
        Returns: {
          success: boolean;
          deleted_matches: number;
          unpaired_events: number;
          tournament_status: string;
        };
      };
      verify_court_pin: {
        Args: {
          p_court_number: number;
          p_pin: string;
          p_tournament_id?: string | null;
        };
        Returns: {
          success: boolean;
          code?: string;
          message?: string;
          tournamentId?: string;
          tournamentSlug?: string;
          tournamentName?: string;
          courtNumber?: number;
          courtsCount?: number;
          refereeName?: string;
          role?: string;
        };
      };
      list_tournament_court_pins: {
        Args: {
          p_tournament: string;
        };
        Returns: {
          courtNumber: number;
          hasPin: boolean;
          refereeName: string | null;
          updatedAt: string | null;
          assignedEmail: string | null;
        }[];
      };
      set_tournament_court_pin: {
        Args: {
          p_tournament: string;
          p_court_number: number;
          p_pin: string;
          p_referee_name?: string | null;
        };
        Returns: {
          success: boolean;
          hasPin: boolean;
          courtNumber: number;
          refereeName?: string | null;
        };
      };
      court_pin_get_board: {
        Args: {
          p_slug: string;
          p_court_number: number;
          p_pin?: string | null;
        };
        Returns: {
          tournament: {
            id: string;
            slug: string;
            name: string;
            status: string;
            startDate: string;
            endDate: string;
            courtsCount: number;
            published: boolean;
          };
          authMode: 'manager' | 'email_referee' | 'pin_referee';
          refereeName: string;
          events: {
            id: string;
            name: string;
            eventType: string;
            format: string;
            stageConfigs: Record<string, unknown> | null;
          }[];
          teams: {
            id: string;
            event: string;
            name: string;
            club: string | null;
            seed: number | null;
            medal: number | null;
            members: string[];
            memberNames?: string[];
          }[];
          matches: {
            id: string;
            event: string;
            stage: 'group' | 'knockout';
            round: number;
            position: number;
            number: number;
            label: string;
            a: string | null;
            b: string | null;
            left: string | null;
            right: string | null;
            winner: string | null;
            games: { scoreA: number; scoreB: number }[];
            pa: number;
            pb: number;
            version: number;
            status: 'pending' | 'ready' | 'in_progress' | 'completed';
            bye: boolean;
            time: string | null;
            court: number | null;
            minutes: number;
          }[];
        };
      };
      vt_court_score: {
        Args: {
          p_match: string;
          p_version: number;
          p_action: 'start' | 'point' | 'unpoint' | 'undo_game';
          p_side?: 'a' | 'b' | null;
          p_court_number?: number | null;
          p_pin?: string | null;
        };
        Returns: {
          success: boolean;
          matchId?: string;
        };
      };
      vt_set_match_score: {
        Args: {
          p_match: string;
          p_version: number;
          p_games: { scoreA: number; scoreB: number }[];
          p_court_number?: number | null;
          p_pin?: string | null;
        };
        Returns: {
          success: boolean;
          matchId?: string;
          status?: string;
          winnerId?: string;
        };
      };
      calculate_club_rankings: {
        Args: {
          p_tournament_id?: string | null;
        };
        Returns: {
          rank: number;
          club_name: string;
          tournaments_count: number;
          gold_medals: number;
          silver_medals: number;
          bronze_medals: number;
          total_points: number;
        }[];
      };
    };
    Enums: Record<string, never>;
  };
};
