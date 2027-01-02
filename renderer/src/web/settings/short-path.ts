export function shortPath(file: string | null | undefined): string {
  if (!file) return '';
  // The Windows user folder is often the player's real name, and this text shows on stream.
  const parts = file.replace(/^[a-z]:[\\/]users[\\/][^\\/]+/i, '…').split(/[\\/]/);
  return parts.length > 3 ? '…\\' + parts.slice(-3).join('\\') : parts.join('\\');
}
