// How people are shown: SciLog stores authors as e-mail addresses or account names.

/** "mara.keller@example.org" -> "mara.keller"; a plain account name is returned unchanged. */
export function localPart(author: string | null | undefined): string {
  if (!author) return '';
  const at = author.indexOf('@');
  return at > 0 ? author.slice(0, at) : author;
}

/** The "@example.org" half of an address, or '' for a plain account name. */
export function domainPart(author: string | null | undefined): string {
  if (!author) return '';
  const at = author.indexOf('@');
  return at > 0 ? author.slice(at) : '';
}

/** Two letters for an avatar: "mara.keller" -> "MK", "bec" -> "BE". */
export function initialsOf(author: string | null | undefined): string {
  const words = localPart(author)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[words.length - 1][0]).toUpperCase();
}

/** 1 to 6, stable for an author: picks one of the avatar colour pairs. */
export function toneOf(author: string | null | undefined): number {
  let hash = 0;
  for (const char of author ?? '') hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return (hash % 6) + 1;
}
