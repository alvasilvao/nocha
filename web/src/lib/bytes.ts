/** A size as people read it: '812 B', '3.4 KB', '105 MB' (1 KB = 1024 bytes). */
export function sizeText(bytes: number) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let n = bytes
  let u = 0
  // 999.5, not 1024: '0.98 MB' reads better than '1000 KB', and rounding never gives four digits.
  while (n >= 999.5 && u < units.length - 1) {
    n /= 1024
    u++
  }
  return `${u && n < 9.95 ? n.toFixed(1) : Math.round(n)} ${units[u]}`
}
