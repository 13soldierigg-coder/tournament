import { describe, expect, it } from 'vitest';
import { registrationOpen } from '@/lib/registrationWindow';
import { calendarFile, previewDetails, type Details } from './details';
import { samples, detailUrl } from '@/components/home/tournaments';

describe('Public tournament view', () => {
  it('treats date-only deadlines as inclusive in Vietnam', () => {
    const tour = { status: 'registration_open' as const, registrationDeadline: '2027-01-02' };
    expect(registrationOpen(tour, Date.parse('2027-01-02T16:59:59Z'))).toBe(true);
    expect(registrationOpen(tour, Date.parse('2027-01-02T17:00:00Z'))).toBe(false);
  });
  it('honors timestamps and closed states', () => {
    const deadline = '2027-01-02T13:15:00+07:00';
    expect(
      registrationOpen(
        { status: 'registration_open', registrationDeadline: deadline },
        Date.parse(deadline) + 1
      )
    ).toBe(false);
    expect(registrationOpen({ status: 'registration_closed' })).toBe(false);
    expect(registrationOpen({ status: 'registration_open' })).toBe(true);
    expect(registrationOpen({ status: 'registration_open', registrationDeadline: 'invalid' })).toBe(
      false
    );
  });
  it('keeps preview links separate and disables preview data outside development', () => {
    for (const sample of samples) {
      expect(detailUrl(sample)).toBe('/preview/' + sample.slug);
      expect(previewDetails(sample.slug)).toBeUndefined();
      expect(detailUrl({ ...sample, sample: false })).toBe('/tournaments/' + sample.slug);
    }
  });
  it('exports inclusive tournament days using an exclusive iCalendar end date', () => {
    const t = { ...samples[0], venueVi: 'Sân 1, khu A\nSảnh B', endDate: '2027-01-31' } as Details;
    const ics = decodeURIComponent(calendarFile(t, false));
    expect(ics).toContain('DTSTART;VALUE=DATE:20270109\r\nDTEND;VALUE=DATE:20270201');
    expect(ics).toContain('LOCATION:Sân 1\\, khu A\\nSảnh B');
    expect(ics).toContain('SUMMARY:[Minh họa]');
  });
});
