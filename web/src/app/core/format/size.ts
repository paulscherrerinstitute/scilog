// Sizes of files and datasets, in the binary units that file managers show.

const UNITS = ['bytes', 'KB', 'MB', 'GB', 'TB', 'PB'];

/** 48213552112 -> "44.9 GB"; 512 -> "512 bytes"; nothing for a missing or negative value. */
export function fileSize(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return '';
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const digits = unit === 0 || value >= 100 ? 0 : 1;
  return `${value.toFixed(digits)} ${UNITS[unit]}`;
}
