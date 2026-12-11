// Cropped YGOPRODeck artwork bundled in public/deck-art, indexed by card passcode.
const decksByCard = new Map([
  ['58916810', 'blitzclique'],    // Crackle Blitzclique
  ['60461804', 'destiny-hero'],   // Destiny HERO - Destroyer Phoenix Enforcer
  ['69815951', 'drytron'],        // Drytron Meteonis Draconids
  ['56733747', 'elemental-hero'], // Elemental HERO Shining Neos Wingman
  ['72309040', 'ghoti'],          // Ghoti of the Deep Beyond
  ['74063034', 'invoked'],        // Invocation
  ['93854893', 'orcust'],         // Dingirsu, the Orcust of the Evening Star
  ['33599853', 'rolad'],          // Light and Darkness Ritual
  ['14307929', 'white-forest'],   // Diabell, Queen of the White Forest
  ['21522601', 'witchcrafter'],   // Witchcrafter Madame Verre
]);

const bundledDecks = new Set(decksByCard.values());

export function getDeckArtwork(name?: string) {
  const key = name?.trim().toLowerCase().replace(/\s+/g, '-');
  const deck = key === 'light-and-darkness-ritual' || key === 'ritual-of-light-and-darkness' ? 'rolad' : key;
  return deck && bundledDecks.has(deck) ? `/deck-art/${deck}.webp` : undefined;
}

export function getSharedArtwork(url?: string) {
  const source = url?.trim();
  // Some older archetypes store a gallery page where the image URL belongs.
  if (!source || /^https?:\/\/(?:www\.)?deviantart\.com\/[^/]+\/art\//i.test(source)) return undefined;

  const card = /^https:\/\/images\.ygoprodeck\.com\/images\/cards(?:_cropped)?\/(\d+)\.jpg$/i.exec(source);
  const deck = card && decksByCard.get(card[1]);
  return deck ? `/deck-art/${deck}.webp` : source;
}
