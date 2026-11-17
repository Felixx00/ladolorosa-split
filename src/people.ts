// Stable per-person colours and initials for avatars.

/**
 * Deep, warm-leaning hues that all carry white initials at WCAG AA.
 * Cobalt (the primary, reserved for "you") and terracotta (reserved for "unclaimed") are left out.
 */
const AVATAR_COLORS = [
  '#9b3d5c', // rose
  '#7a3e8e', // violet
  '#1f6f8b', // ocean
  '#22766e', // teal
  '#3b7448', // green
  '#66742a', // olive
  '#866016', // ochre
  '#8a4a2e', // sienna
  '#a23b3b', // brick
  '#4f5d75', // slate blue
  '#6e5544', // cocoa
  '#5b4ba0', // indigo
  '#b0446f', // raspberry
  '#2e6f5e', // pine
  '#76504f', // rosewood
  '#5d5a8a', // lavender
]

function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** Same name, same colour, on every device */
export function colorFor(name: string): string {
  return AVATAR_COLORS[hash(name.trim().toLocaleLowerCase()) % AVATAR_COLORS.length]
}

/** "Ana" -> "A", "Ana Luisa" -> "AL", "núria" -> "N" */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return '?'
  const first = [...words[0]][0] ?? '?'
  const second = words.length > 1 ? ([...words[words.length - 1]][0] ?? '') : ''
  return (first + second).toLocaleUpperCase()
}
