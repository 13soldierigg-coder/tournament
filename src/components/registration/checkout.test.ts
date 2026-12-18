import { describe, expect, it } from 'vitest';
import { checkout, validPlayer, validReceipt, validBank, tieredPairing } from './checkout';
import { getStoredRegistrations, holdRegistrationSlot } from '@/lib/services/registrationService';
import type { Details } from '@/components/tournaments/public/details';
import type { MockEvent } from '@/data/mockTournaments';

const event: MockEvent = {
  id: 'md',
  eventType: 'md',
  maxEntries: 16,
  currentEntries: 0,
  entryFee: 500000,
  nameVi: 'Đôi nam',
  nameEn: 'Doubles',
};
const player = { name: 'Minh', partner: 'Hoàng', phone: '+84 900 000 000', club: '' };
describe('Athlete checkout', () => {
  it('requires a doubles partner and a valid contact number', () => {
    expect(validPlayer(player, event)).toBe(true);
    expect(validPlayer({ ...player, partner: '  ' }, event)).toBe(false);
    expect(validPlayer({ ...player, phone: '1234' }, event)).toBe(false);
    expect(validPlayer({ ...player, partner: '' }, { ...event, eventType: 'ms' })).toBe(true);
    const tieredEvent: MockEvent = {
      ...event,
      pairingMode: 'draw_tiered',
      pairingPreset: '4_tier',
    };
    expect(tieredPairing(tieredEvent)).toBe(true);
    expect(validPlayer({ ...player, partner: '' }, tieredEvent)).toBe(true);
  });
  it('rejects incomplete or legacy demo bank settings', () => {
    expect(validBank()).toBe(false);
    expect(
      validBank({
        bankName: 'MB',
        bankId: 'MB',
        accountNumber: '0988889999',
        accountHolder: 'DEMO',
      })
    ).toBe(false);
  });
  it('limits size and file type', () => {
    expect(validReceipt(new File(['x'], 'test.jpg', { type: 'image/jpeg' }))).toBe(true);
    expect(validReceipt(new File(['x'], 'test.svg', { type: 'image/svg+xml' }))).toBe(false);
    expect(
      validReceipt(new File([new Uint8Array(5242881)], 'test.png', { type: 'image/png' }))
    ).toBe(false);
  });
  it('simulates one fee per pair without exposing payment details', async () => {
    const order = await checkout({ sample: true } as Details, event, player);
    expect(order).toMatchObject({ state: 'pending', fee: 500000, team: 'Minh / Hoàng' });
    expect(order.bank).toBeUndefined();
  });
  it('skips payment for a free singles event and omits previous partner', async () => {
    expect(
      await checkout(
        { sample: true } as Details,
        { ...event, entryFee: 0, eventType: 'ms' },
        player
      )
    ).toMatchObject({ state: 'submitted', team: 'Minh', fee: 0 });
  });
  it('does not collect real fees for offline tournaments', async () => {
    await expect(checkout({ id: 'tour-123' } as Details, event, player)).rejects.toThrow('OFFLINE');
  });
  it('never confirms a paid registration just because a receipt URL is provided', async () => {
    const res = await holdRegistrationSlot({
      tournamentId: 'tour-local-paid',
      tournamentSlug: 'local-paid',
      eventId: 'ev-1',
      athleteId: 'ath-1',
      athleteName: 'Minh',
      paymentAmount: 500000,
      proofImageUrl: 'user/reg/receipt.jpg',
    });
    expect(res.success).toBe(true);
    const saved = getStoredRegistrations().find((r) => r.id === res.registrationId);
    expect(saved?.status).toBe('pending_payment');
  });
});
