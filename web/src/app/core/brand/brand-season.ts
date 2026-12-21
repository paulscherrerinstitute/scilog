// Gregorian computus, counting April 1 as March 32.
function easterSundayInMarch(year: number): number {
  const cycle = year % 19;
  const century = Math.floor(year / 100);
  const withinCentury = year % 100;
  const correction = Math.floor((century - Math.floor((century + 8) / 25) + 1) / 3);
  const epact = (19 * cycle + century - Math.floor(century / 4) - correction + 15) % 30;
  const weekday =
    (32 + 2 * (century % 4) + 2 * Math.floor(withinCentury / 4) - epact - (withinCentury % 4)) % 7;
  const adjustment = Math.floor((cycle + 11 * epact + 22 * weekday) / 451);
  return 22 + epact + weekday - 7 * adjustment;
}

export function brandSeason(date: Date) {
  const month = date.getMonth() + 1;
  const day = date.getDate();
  if (month === 2 && day === 11) return 'women-in-science';
  if (month === 5 && day === 16) return 'synchrotron';
  if (month === 11 && day === 10) return 'world-science-day';
  if ((month === 7 && day >= 30) || (month === 8 && day === 1)) return 'swiss';
  if (month === 12 && day >= 20 && day <= 25) return 'december';
  if (month === 7 && day >= 25) return 'summer';
  if (month === 3 || month === 4) {
    const offset = day + (month === 4 ? 31 : 0) - easterSundayInMarch(date.getFullYear());
    if (offset >= -2 && offset <= 1) return 'easter';
  }
  return null;
}
