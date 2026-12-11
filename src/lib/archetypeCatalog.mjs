/** @param {unknown} names */
export function normalizeCatalog(names) {
  if (!Array.isArray(names) || !names.length) throw new Error('Expected a non-empty archetype catalog.');
  /** @type {Map<string, string>} */
  const unique = new Map();
  for (const name of names) {
    if (typeof name !== 'string' || !name.trim()) throw new Error('Invalid archetype name.');
    const clean = name.trim().normalize('NFC');
    const key = clean.toLowerCase();
    if (!unique.has(key)) unique.set(key, clean);
  }
  return Array.from(unique.values()).sort();
}

/**
 * Reject unexpectedly truncated responses before replacing a complete snapshot.
 * @param {string[]} names
 * @param {number} previousCount
 */
export function checkCatalogSize(names, previousCount) {
  if (names.length < previousCount * 0.9) {
    throw new Error(`Catalog shrank from ${previousCount} to ${names.length} archetypes.`);
  }
  return names;
}
