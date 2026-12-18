import { describe, expect, it } from 'vitest';
import {
  computeReconciliationStats,
  extractContactPhone,
  filterRegistrations,
  getLatestProof,
  getPaymentReviewState,
  hasPendingReceipt,
  reviewable,
  mapReconciliationError,
  type RegistrationRow,
} from './reconciliation';

function makeRow(overrides: Partial<RegistrationRow> = {}): RegistrationRow {
  return {
    id: 'reg-1',
    tournament_id: 'tour-1',
    event_id: 'ev-md',
    athlete_id: 'ath-1',
    partner_id: null,
    partner_name: 'Trần Hoàng',
    team_name: 'Nguyễn Minh / Trần Hoàng',
    club: 'CLB Sao Mai',
    status: 'pending',
    payment_status: 'unpaid',
    payment_amount: 500000,
    payment_ref: 'VT1234567890ABCD',
    waitlist_expires_at: null,
    notes: 'Contact 0901234567',
    admin_notes: null,
    registered_at: '2026-12-15T09:00:00+07:00',
    reviewed_at: null,
    athlete: {
      id: 'ath-1',
      full_name: 'Nguyễn Minh',
      display_name: 'Nguyễn Minh',
      phone: null,
      email: 'minh@example.com',
      club: 'CLB Sao Mai',
    },
    partner: null,
    event: {
      id: 'ev-md',
      name: 'Đôi nam',
      event_type: 'md',
      registration_fee: 500000,
      max_entries: 32,
    },
    proofs: [],
    ...overrides,
  };
}

describe('Organizer reconciliation helpers', () => {
  it('separates free approval from received payments', () => {
    const free = makeRow({ payment_status: 'waived', payment_amount: 0 });
    expect(reviewable(free)).toBe(true);
    expect(reviewable({ ...free, status: 'approved' })).toBe(false);
    expect(reviewable({ ...free, payment_amount: 1 })).toBe(false);
    expect(getPaymentReviewState({ ...free, status: 'rejected' })).toBe('rejected');
    expect(
      filterRegistrations([free], { query: '', eventId: 'all', reviewFilter: 'paid' })
    ).toHaveLength(0);
    expect(computeReconciliationStats([free])).toMatchObject({
      pendingReceipts: 0,
      confirmedAmount: 0,
    });
  });
  it('picks newest proof from 1-to-many payment_proofs', () => {
    const row = makeRow({
      proofs: [
        {
          id: 'old',
          storage_path: 'u/r/old.jpg',
          submitted_by: 'u',
          created_at: '2026-12-15T08:00:00Z',
          verified_at: null,
          verified_by: null,
        },
        {
          id: 'new',
          storage_path: 'u/r/new.jpg',
          submitted_by: 'u',
          created_at: '2026-12-15T09:15:00Z',
          verified_at: null,
          verified_by: null,
        },
      ],
    });
    expect(getLatestProof(row)?.id).toBe('new');
  });

  it('does not treat a rejected proof as a pending payment on resubmission', () => {
    const proof = {
      id: 'old',
      storage_path: 'old.png',
      submitted_by: 'u',
      created_at: '2026-12-14T09:00:00Z',
      verified_at: null,
      verified_by: null,
      rejected_at: '2026-12-14T10:00:00Z',
    };
    const row = makeRow({ status: 'pending', payment_status: 'unpaid', proofs: [proof] });
    expect(reviewable(row)).toBe(false);
    expect(computeReconciliationStats([row]).pendingReceipts).toBe(0);
    row.proofs.push({ ...proof, id: 'new', rejected_at: null, created_at: '2026-12-15T09:00:00Z' });
    expect(reviewable(row)).toBe(true);
    expect(getLatestProof(row)?.id).toBe('new');
  });

  it('computes pending receipt stats excluding paid, waived, rejected, and empty rows', () => {
    const pendingWithProof = makeRow({
      id: 'r-pending',
      payment_amount: 500000,
      proofs: [
        {
          id: 'p1',
          storage_path: 'u/r/1.jpg',
          submitted_by: 'u',
          created_at: '2026-12-15T09:10:00Z',
          verified_at: null,
          verified_by: null,
        },
      ],
    });
    const waitlistedWithProof = makeRow({
      id: 'r-wait',
      status: 'waitlisted',
      payment_amount: 300000,
      proofs: [
        {
          id: 'p2',
          storage_path: 'u/r/2.jpg',
          submitted_by: 'u',
          created_at: '2026-12-15T09:12:00Z',
          verified_at: null,
          verified_by: null,
        },
      ],
    });
    const alreadyPaid = makeRow({
      id: 'r-paid',
      status: 'approved',
      payment_status: 'paid',
      payment_amount: 500000,
      proofs: [
        {
          id: 'p3',
          storage_path: 'u/r/3.jpg',
          submitted_by: 'u',
          created_at: '2026-12-15T07:00:00Z',
          verified_at: '2026-12-15T07:30:00Z',
          verified_by: 'org',
        },
      ],
    });
    const rejectedWithProof = makeRow({
      id: 'r-rej',
      status: 'rejected',
      payment_status: 'unpaid',
      payment_amount: 200000,
      proofs: [
        {
          id: 'p4',
          storage_path: 'u/r/4.jpg',
          submitted_by: 'u',
          created_at: '2026-12-15T06:00:00Z',
          verified_at: null,
          verified_by: null,
        },
      ],
    });
    const awaitingReceipt = makeRow({
      id: 'r-await',
      payment_amount: 500000,
      proofs: [],
    });
    const waivedFree = makeRow({
      id: 'r-free',
      status: 'approved',
      payment_status: 'waived',
      payment_amount: 0,
      proofs: [],
    });

    expect(hasPendingReceipt(pendingWithProof)).toBe(true);
    expect(hasPendingReceipt(alreadyPaid)).toBe(false);
    expect(hasPendingReceipt(rejectedWithProof)).toBe(false);
    expect(getPaymentReviewState(rejectedWithProof)).toBe('rejected');
    expect(getPaymentReviewState(awaitingReceipt)).toBe('awaiting_receipt');

    const stats = computeReconciliationStats([
      pendingWithProof,
      waitlistedWithProof,
      alreadyPaid,
      rejectedWithProof,
      awaitingReceipt,
      waivedFree,
    ]);

    expect(stats).toEqual({
      totalEntries: 6,
      approvedEntries: 2,
      pendingReceipts: 2,
      pendingAmount: 800000,
      confirmedAmount: 500000,
    });
  });

  it('extracts contact phone from athlete profile or fallback notes', () => {
    expect(extractContactPhone(makeRow())).toBe('0901234567');
    expect(
      extractContactPhone(
        makeRow({
          athlete: {
            id: 'a',
            full_name: 'A',
            display_name: null,
            phone: '0988776655',
            email: null,
            club: null,
          },
        })
      )
    ).toBe('0988776655');
  });

  it('filters by accent-insensitive query, event, and review status', () => {
    const r1 = makeRow({
      id: '1',
      event_id: 'ev-md',
      team_name: 'Đặng Quốc Bảo / Lê Anh',
      payment_ref: 'VTAAA111',
      proofs: [
        {
          id: 'p1',
          storage_path: 'a/b/c.png',
          submitted_by: 'u',
          created_at: '2026-12-15T09:00:00Z',
          verified_at: null,
          verified_by: null,
        },
      ],
    });
    const r2 = makeRow({
      id: '2',
      event_id: 'ev-ws',
      team_name: 'Phạm Linh',
      status: 'approved',
      payment_status: 'paid',
      payment_ref: 'VTBBB222',
    });

    expect(
      filterRegistrations([r1, r2], {
        query: 'quoc bao',
        eventId: 'all',
        reviewFilter: 'pending_review',
      }).map((r) => r.id)
    ).toEqual(['1']);

    expect(
      filterRegistrations([r1, r2], {
        query: 'VTBBB222',
        eventId: 'ev-ws',
        reviewFilter: 'paid',
      }).map((r) => r.id)
    ).toEqual(['2']);
  });

  it('maps SQL and PostgREST errors to actionable messages', () => {
    expect(mapReconciliationError(new Error('FORBIDDEN'), false)).toContain('chủ giải');
    expect(mapReconciliationError(new Error('NO_PENDING_RECEIPT'), false)).toContain('biên lai');
    expect(mapReconciliationError({ code: 'PGRST202', message: 'not found' }, false)).toContain(
      'sql/registration_reconciliation.sql'
    );
  });
});
