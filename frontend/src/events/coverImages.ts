// Default event cover photographs, bundled locally. Sources, authors and licences are listed in
// src/assets/covers/ATTRIBUTION.md. An administrator's own image URL always comes first.
import artsCulture from '../assets/covers/arts-culture.webp'
import business from '../assets/covers/business.webp'
import comedy from '../assets/covers/comedy.webp'
import education from '../assets/covers/education.webp'
import foodDrink from '../assets/covers/food-drink.webp'
import gaming from '../assets/covers/gaming.webp'
import music from '../assets/covers/music.webp'
import other from '../assets/covers/other.webp'
import sports from '../assets/covers/sports.webp'
import technology from '../assets/covers/technology.webp'

/** Used for unknown categories and as the last photograph to try. */
export const GENERIC_COVER = other

// Keys are lower-case category names: the ten offered categories plus a few legacy names that
// events created before the fixed list may carry.
const CATEGORY_COVERS: Record<string, string> = {
  'music': music, 'technology': technology, 'sports': sports, 'comedy': comedy,
  'arts & culture': artsCulture, 'business': business, 'education': education,
  'food & drink': foodDrink, 'gaming': gaming, 'other': other,
  'concert': music, 'concerts': music, 'tech': technology, 'sport': sports,
  'theatre': artsCulture, 'theater': artsCulture, 'arts': artsCulture, 'art': artsCulture,
  'food': foodDrink, 'esports': gaming, 'workshop': education, 'conference': business,
}

export function categoryCover(category: string | null | undefined) {
  return CATEGORY_COVERS[(category ?? '').trim().toLowerCase()] ?? GENERIC_COVER
}

/** Images to try in order: the administrator's URL if set, the category photograph, the generic one. */
export function coverCandidates(imageUrl: string | null | undefined, category: string | null | undefined) {
  const custom = imageUrl?.trim()
  return [...new Set([custom, categoryCover(category), GENERIC_COVER].filter((src): src is string => Boolean(src)))]
}
