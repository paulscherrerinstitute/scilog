import { brandSeason } from './brand-season';

describe('brandSeason', () => {
  it.each([
    ['2026-02-10', null],
    ['2026-02-11', 'women-in-science'],
    ['2026-02-12', null],
    ['2026-05-15', null],
    ['2026-05-16', 'synchrotron'],
    ['2026-05-17', null],
    ['2026-11-09', null],
    ['2026-11-10', 'world-science-day'],
    ['2026-11-11', null],
    ['2024-03-28', null],
    ['2024-03-29', 'easter'],
    ['2024-04-01', 'easter'],
    ['2024-04-02', null],
    ['2026-04-05', 'easter'],
    ['2026-07-24', null],
    ['2026-07-25', 'summer'],
    ['2026-07-29', 'summer'],
    ['2026-07-30', 'swiss'],
    ['2026-08-01', 'swiss'],
    ['2026-08-02', null],
    ['2026-11-30', null],
    ['2026-12-19', null],
    ['2026-12-20', 'december'],
    ['2026-12-25', 'december'],
    ['2026-12-26', null],
    ['2027-01-01', null],
  ])('selects the local season on %s', (date, expected) => {
    expect(brandSeason(new Date(date + 'T00:00:00'))).toBe(expected);
  });
});
