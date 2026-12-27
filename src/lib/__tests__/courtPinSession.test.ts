import { describe, it, expect, beforeEach } from 'vitest';
import {
  saveCourtPinSession,
  getCourtPinSession,
  clearCourtPinSession,
  clearAllCourtPinSessions,
  listPreviewCourtPins,
  setPreviewCourtPin,
  verifyPreviewCourtPin,
} from '../courtPinSession';

describe('courtPinSession', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('stores, retrieves, and clears a court PIN session within TTL', () => {
    const now = Date.now();
    saveCourtPinSession(
      {
        tournamentId: 'tour-1',
        tournamentSlug: 'giai-cuoi-nam',
        tournamentName: 'Giải Cuối Năm',
        courtNumber: 2,
        courtsCount: 4,
        pin: '4821',
        refereeName: 'Trọng tài Minh',
      },
      now
    );

    const active = getCourtPinSession('giai-cuoi-nam', 2);
    expect(active).not.toBeNull();
    expect(active?.pin).toBe('4821');
    expect(active?.refereeName).toBe('Trọng tài Minh');
    expect(getCourtPinSession('giai-cuoi-nam', 1)).toBeNull();

    clearCourtPinSession('giai-cuoi-nam', 2);
    expect(getCourtPinSession('giai-cuoi-nam', 2)).toBeNull();
  });

  it('prunes expired PIN sessions automatically', () => {
    const past = Date.now() - 17 * 60 * 60 * 1000;
    saveCourtPinSession(
      {
        tournamentId: 'tour-1',
        tournamentSlug: 'giai-cuoi-nam',
        tournamentName: 'Giải Cuối Năm',
        courtNumber: 1,
        pin: '1234',
        refereeName: 'Trọng tài 1',
      },
      past
    );

    expect(getCourtPinSession('giai-cuoi-nam', 1)).toBeNull();

    saveCourtPinSession({
      tournamentId: 'tour-1',
      tournamentSlug: 'giai-cuoi-nam',
      tournamentName: 'Giải Cuối Năm',
      courtNumber: 3,
      pin: '5678',
      refereeName: 'Trọng tài 3',
    });
    clearAllCourtPinSessions();
    expect(getCourtPinSession('giai-cuoi-nam', 3)).toBeNull();
  });

  it('manages preview court PINs and validates PIN format', () => {
    expect(() => setPreviewCourtPin('demo', 1, '12')).toThrow('INVALID_PIN_FORMAT');

    setPreviewCourtPin('demo', 1, '5588', 'Anh Tuấn');
    const slots = listPreviewCourtPins('demo', 4);
    expect(slots).toHaveLength(4);
    expect(slots[0].hasPin).toBe(true);
    expect(slots[0].refereeName).toBe('Anh Tuấn');
    expect(slots[1].hasPin).toBe(false);

    expect(verifyPreviewCourtPin('demo', 1, '5588')).toEqual({
      valid: true,
      refereeName: 'Anh Tuấn',
    });
    expect(verifyPreviewCourtPin('demo', 1, '1234').valid).toBe(false);

    setPreviewCourtPin('demo', 1, '');
    expect(listPreviewCourtPins('demo', 4)[0].hasPin).toBe(false);
  });
});
