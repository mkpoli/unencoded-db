import { translate } from './i18n'

// `initial` and `final` are the two spellers of a 切身字: the part read for its initial and the part read for its final.
export const ROLES = ['semantic', 'phonetic', 'symbol', 'initial', 'final'] as const
export type Role = (typeof ROLES)[number]

export const FORMATIONS = ['phonoSemantic', 'ideographic', 'indicative', 'sign', 'fanqie', 'single', 'unknown'] as const
export type Formation = (typeof FORMATIONS)[number]

export const ROLE_MAX = 40
export const FORMATION_MAX = 40

export type RoleTone = Role | 'custom'

/** The color-palette bucket for a component role, or null when no role is set. */
export function roleTone(role: string): RoleTone | null {
  if (!role) return null
  return (ROLES as readonly string[]).includes(role) ? (role as Role) : 'custom'
}

/** The localized label of a standard role, or custom text as the editor wrote it. */
export function roleLabel(locale: string, role: string): string {
  return (ROLES as readonly string[]).includes(role) ? translate(locale, `role.${role}`) : role
}

/** The localized label of a standard formation, or custom text as the editor wrote it. */
export function formationLabel(locale: string, formation: string): string {
  return (FORMATIONS as readonly string[]).includes(formation) ? translate(locale, `formation.${formation}`) : formation
}

/** The stored role for what an editor typed: a standard code, or the text as written. */
export function roleFromLabel(locale: string, text: string): string {
  const value = [...text.normalize('NFC').trim()].slice(0, ROLE_MAX).join('')
  if (!value) return ''
  if ((ROLES as readonly string[]).includes(value)) return value
  return ROLES.find(role => roleLabel(locale, role) === value) ?? value
}

/** The stored formation for what an editor typed: a standard code, or the text as written. */
export function formationFromLabel(locale: string, text: string): string {
  const value = [...text.normalize('NFC').trim()].slice(0, FORMATION_MAX).join('')
  if (!value) return ''
  if ((FORMATIONS as readonly string[]).includes(value)) return value
  return FORMATIONS.find(formation => formationLabel(locale, formation) === value) ?? value
}
