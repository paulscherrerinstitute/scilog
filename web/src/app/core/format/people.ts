/** "mara.keller@example.org" -> "mara.keller" */
export function localPart(author: string | null | undefined): string {
  if (!author) return '';
  const at = author.indexOf('@');
  return at > 0 ? author.slice(0, at) : author;
}

export function domainPart(author: string | null | undefined): string {
  if (!author) return '';
  const at = author.indexOf('@');
  return at > 0 ? author.slice(at) : '';
}

/** "mara.keller" -> "MK" */
export function initialsOf(author: string | null | undefined): string {
  const words = localPart(author)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[words.length - 1][0]).toUpperCase();
}

export function toneOf(author: string | null | undefined): number {
  let hash = 0;
  for (const char of author ?? '') hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return (hash % 6) + 1;
}
