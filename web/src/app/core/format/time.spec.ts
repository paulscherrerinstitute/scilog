import { dayHeading } from './time';

describe('dayHeading', () => {
  const now = new Date(2026, 11, 10, 0, 5);

  it('calls the latest two days Today and Yesterday, from midnight on', () => {
    expect(dayHeading(new Date(2026, 11, 10, 0, 1), now)).toBe('Today');
    expect(dayHeading(new Date(2026, 11, 9, 23, 59), now)).toBe('Yesterday');
    expect(dayHeading(new Date(2026, 11, 9, 0, 0).toISOString(), now)).toBe('Yesterday');
  });

  it('names an earlier day of this year by weekday, day and month', () => {
    expect(dayHeading(new Date(2026, 11, 3, 9, 0), now)).toMatch(/^Thursday,? 3 December$/);
  });

  it('adds the year for a day of another year', () => {
    expect(dayHeading(new Date(2025, 11, 31, 9, 0), now)).toMatch(/^Wednesday,? 31 December 2025$/);
  });

  it('is empty without a date', () => {
    expect(dayHeading(undefined, now)).toBe('');
    expect(dayHeading('not a date', now)).toBe('');
  });
});
