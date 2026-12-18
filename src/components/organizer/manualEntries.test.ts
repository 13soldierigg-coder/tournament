import { describe, expect, it } from 'vitest';
import {
  isDoublesEvent,
  isManualPendingUnpaid,
  isManualRegistration,
  parseBulkManualEntries,
} from './manualEntries';

describe('parseBulkManualEntries', () => {
  it('parses Excel tab-separated doubles rows with club and phone', () => {
    const raw = [
      'Nguyễn Văn A\tTrần Văn B\tCLB Sao Mai\t0901234567',
      'Lê Minh / Phạm Hùng\tCLB Cầu Giấy\t+84987654321',
    ].join('\n');

    const parsed = parseBulkManualEntries(raw, true, 'CLB Mặc Định');
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({
      athleteName: 'Nguyễn Văn A',
      partnerName: 'Trần Văn B',
      club: 'CLB Sao Mai',
      phone: '0901234567',
      error: null,
    });
    expect(parsed[1]).toMatchObject({
      athleteName: 'Lê Minh',
      partnerName: 'Phạm Hùng',
      club: 'CLB Cầu Giấy',
      phone: '+84987654321',
      error: null,
    });
  });

  it('parses Zalo numbered lists with dashes and parenthesized clubs', () => {
    const raw = [
      '1. Nguyễn Minh / Trần Hoàng - CLB Sao Mai - 0901234567',
      '2) Lê Sơn + Gia Bảo (CLB Đống Đa)',
      '3 - Vũ Tuấn & Phạm Nam',
    ].join('\n');

    const parsed = parseBulkManualEntries(raw, true, 'Tự do');
    expect(parsed.map((r) => ({ ...r, raw: undefined }))).toEqual([
      {
        lineNumber: 1,
        raw: undefined,
        athleteName: 'Nguyễn Minh',
        partnerName: 'Trần Hoàng',
        club: 'CLB Sao Mai',
        phone: '0901234567',
        pairingTier: null,
        error: null,
      },
      {
        lineNumber: 2,
        raw: undefined,
        athleteName: 'Lê Sơn',
        partnerName: 'Gia Bảo',
        club: 'CLB Đống Đa',
        phone: '',
        pairingTier: null,
        error: null,
      },
      {
        lineNumber: 3,
        raw: undefined,
        athleteName: 'Vũ Tuấn',
        partnerName: 'Phạm Nam',
        club: 'Tự do',
        phone: '',
        pairingTier: null,
        error: null,
      },
    ]);
  });

  it('parses singles rows cleanly including phone extraction and default club fallback', () => {
    const raw = [
      '1. Đặng Linh Chi - CLB Hoàn Kiếm - 0933445566',
      'Nguyễn Hải Yến\t0911223344',
      'Trần Thu Hà',
    ].join('\n');

    const parsed = parseBulkManualEntries(raw, false, 'CLB Thanh Xuân');
    expect(parsed).toHaveLength(3);
    expect(parsed[0]).toMatchObject({
      athleteName: 'Đặng Linh Chi',
      partnerName: '',
      club: 'CLB Hoàn Kiếm',
      phone: '0933445566',
      error: null,
    });
    expect(parsed[1]).toMatchObject({
      athleteName: 'Nguyễn Hải Yến',
      partnerName: '',
      club: 'CLB Thanh Xuân',
      phone: '0911223344',
      error: null,
    });
    expect(parsed[2]).toMatchObject({
      athleteName: 'Trần Thu Hà',
      club: 'CLB Thanh Xuân',
      error: null,
    });
  });

  it('flags missing partner or identical partner on doubles rows without crashing', () => {
    const raw = [
      'Nguyễn Văn An - CLB Sao Mai',
      'Trần Bình / Trần Bình',
      'Lê Tuấn\t0909888777',
    ].join('\n');

    const parsed = parseBulkManualEntries(raw, true, '');
    expect(parsed[0].error).toBe('MISSING_PARTNER');
    expect(parsed[0].club).toBe('CLB Sao Mai');
    expect(parsed[1].error).toBe('SAME_PARTNER');
    expect(parsed[2].error).toBe('MISSING_PARTNER');
    expect(parsed[2].phone).toBe('0909888777');
  });

  it('identifies doubles event types and manual registrations', () => {
    expect(isDoublesEvent('md')).toBe(true);
    expect(isDoublesEvent('wd')).toBe(true);
    expect(isDoublesEvent('xd')).toBe(true);
    expect(isDoublesEvent('ms')).toBe(false);
    expect(isDoublesEvent('ws')).toBe(false);

    expect(isManualRegistration({ payment_ref: 'MAN8F21A90B1234' })).toBe(true);
    expect(isManualRegistration({ payment_ref: 'VT8F21A90B1234' })).toBe(false);
    expect(isManualPendingUnpaid({ status: 'pending', payment_ref: 'MAN123' })).toBe(true);
    expect(isManualPendingUnpaid({ status: 'approved', payment_ref: 'MAN123' })).toBe(false);
    expect(isManualPendingUnpaid({ status: 'pending', payment_ref: 'VT123' })).toBe(false);
  });

  it('parses individual tiered rows while preserving names ending in A/B/C/D', () => {
    const raw = [
      '1. Nguyễn Văn A | D | CLB VT | 0901234567',
      'Trần Văn B',
      'Lê Quốc Hùng\tTrình A\tCLB Sao Mai',
      'Phạm Thị Lan (Nữ C)',
    ].join('\n');

    const parsed = parseBulkManualEntries(raw, false, 'Tự do', {
      allowTier: true,
      isMixed: true,
    });
    expect(parsed).toHaveLength(4);
    expect(parsed[0]).toMatchObject({
      athleteName: 'Nguyễn Văn A',
      pairingTier: 'D',
      club: 'CLB VT',
      phone: '0901234567',
      error: null,
    });
    expect(parsed[1]).toMatchObject({
      athleteName: 'Trần Văn B',
      pairingTier: null,
      club: 'Tự do',
      error: null,
    });
    expect(parsed[2]).toMatchObject({
      athleteName: 'Lê Quốc Hùng',
      pairingTier: 'A',
      club: 'CLB Sao Mai',
      error: null,
    });
    expect(parsed[3]).toMatchObject({
      athleteName: 'Phạm Thị Lan',
      pairingTier: 'FC',
      club: 'Tự do',
      error: null,
    });
  });
});
