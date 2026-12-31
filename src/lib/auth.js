/**
 * Roles for a counter shop, not an enterprise.
 *
 * `costs` is the meaningful divide: a cashier sells and takes money but never
 * sees what the shop paid, so a purchase price cannot walk out with a leaver.
 */
export const PERMS = [
  'pos', 'returns', 'ledger', 'inventory', 'purchases', 'reports', 'shift',
  'users', 'costs', 'price_override', 'price_tier', 'backup',
]

export const ROLES = {
  admin: {
    name: 'خاوەن دوکان',
    color: 'amber',
    perms: PERMS,
  },
  manager: {
    name: 'سەرپەرشتیار',
    color: 'violet',
    perms: ['pos', 'returns', 'ledger', 'inventory', 'purchases', 'reports', 'shift', 'costs', 'price_override', 'price_tier', 'backup'],
  },
  cashier: {
    name: 'فرۆشیار',
    color: 'sky',
    // No `price_tier`: the tier still follows the customer automatically, the
    // cashier simply cannot move a walk-in onto the cheaper one by hand.
    perms: ['pos', 'returns', 'ledger', 'shift'],
  },
}

export const ROLE_KEYS = Object.keys(ROLES)

/** What each permission means, in the only language this counter speaks. */
export const PERM_LABELS = {
  pos: 'فرۆشتن',
  returns: 'گەڕاندنەوە',
  ledger: 'قەرز',
  inventory: 'کۆگا',
  purchases: 'کڕین و قەرزی کۆمپانیا',
  reports: 'ڕاپۆرتی قازانج',
  shift: 'قاصە',
  users: 'بەکارهێنەران',
  costs: 'بینینی تێچوو',
  price_override: 'گۆڕینی نرخ',
  price_tier: 'هەڵبژاردنی نرخ',
  backup: 'پاشەکەوت',
}

export const permLabel = (key) => PERM_LABELS[key] || key

export const roleName = (key) => (ROLES[key]?.name || key)

export const can = (user, perm) => Boolean(user && ROLES[user.role]?.perms.includes(perm))

/**
 * PINs are hashed before they touch the database, so a backup file on a USB
 * stick never carries a working login in clear text.
 */
export async function hashPin(pin, salt = 'localstore') {
  const data = new TextEncoder().encode(`${salt}:${String(pin)}`)
  const digest = await crypto.subtle.digest('SHA-256', data)
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export async function verifyPin(user, pin) {
  if (!user || !user.pin_hash) return false
  return (await hashPin(pin)) === user.pin_hash
}

/** The tabs a user may reach, in fixed order. */
export const TAB_PERM = {
  pos: 'pos', inventory: 'inventory', ledger: 'ledger',
  returns: 'returns', purchases: 'purchases', reports: 'reports',
  shift: 'shift', users: 'users',
}
