// Credits for the bundled default cover photographs, shown on the public /credits page.
// Same verified data as src/assets/covers/ATTRIBUTION.md; a test keeps the two in step.
export type ImageCredit = {
  file: string
  category: string
  title: string
  sourceUrl: string
  creator: string
  license: string
  licenseUrl: string | null
  /** CC BY and CC BY-SA require attribution; CC0 and public-domain works do not. */
  attributionRequired: boolean
  /** CC BY-SA: adaptations must be shared under the same licence. */
  shareAlike: boolean
}

export const IMAGE_CREDITS: ImageCredit[] = [
  { file: 'music.webp', category: 'Music', title: 'Beach-Please-2022-crowd-stage-lights-night-performance.jpg', sourceUrl: 'https://commons.wikimedia.org/wiki/File:Beach-Please-2022-crowd-stage-lights-night-performance.jpg', creator: 'PinkBeachPlanet', license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0', attributionRequired: true, shareAlike: true },
  { file: 'technology.webp', category: 'Technology', title: 'Lc3 2018 (263681523).jpeg', sourceUrl: 'https://commons.wikimedia.org/wiki/File:Lc3_2018_(263681523).jpeg', creator: 'Lf Asia', license: 'CC BY 3.0', licenseUrl: 'https://creativecommons.org/licenses/by/3.0', attributionRequired: true, shareAlike: false },
  { file: 'sports.webp', category: 'Sports', title: 'CINvLOU 2018-05-26 - Nippert Stadium crowd (41652384344).jpg', sourceUrl: 'https://commons.wikimedia.org/wiki/File:CINvLOU_2018-05-26_-_Nippert_Stadium_crowd_(41652384344).jpg', creator: 'Hayden Schiff from Cincinnati, USA', license: 'CC BY 2.0', licenseUrl: 'https://creativecommons.org/licenses/by/2.0', attributionRequired: true, shareAlike: false },
  { file: 'comedy.webp', category: 'Comedy', title: 'Stand-up comedy - Stage.jpg', sourceUrl: 'https://commons.wikimedia.org/wiki/File:Stand-up_comedy_-_Stage.jpg', creator: 'Carlos Delgado', license: 'CC BY-SA 3.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/3.0', attributionRequired: true, shareAlike: true },
  { file: 'arts-culture.webp', category: 'Arts & Culture', title: 'HKU 香港大學美術博物館 Art Gallery Exhibition hall TT Tsui Building June 2017 IX1 07 visitors.jpg', sourceUrl: 'https://commons.wikimedia.org/wiki/File:HKU_%E9%A6%99%E6%B8%AF%E5%A4%A7%E5%AD%B8%E7%BE%8E%E8%A1%93%E5%8D%9A%E7%89%A9%E9%A4%A8_Art_Gallery_Exhibition_hall_TT_Tsui_Building_June_2017_IX1_07_visitors.jpg', creator: 'Akw OHhaks', license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0', attributionRequired: true, shareAlike: true },
  { file: 'business.webp', category: 'Business', title: '2015 National Civil Rights Conference (20151104-OSEC-LSC-0264).jpg', sourceUrl: 'https://commons.wikimedia.org/wiki/File:2015_National_Civil_Rights_Conference_(20151104-OSEC-LSC-0264).jpg', creator: 'USDAgov', license: 'Public domain', licenseUrl: null, attributionRequired: false, shareAlike: false },
  { file: 'education.webp', category: 'Education', title: 'Audience - Popular Lecture Session On Capturing The Majestic Cat In The Wild Through The Lens By Mrinal Kumar Bandyopadhyay - International Tiger Day Celebration - Science City - Kolkata 2024-08-03 7520.jpg', sourceUrl: 'https://commons.wikimedia.org/wiki/File:Audience_-_Popular_Lecture_Session_On_Capturing_The_Majestic_Cat_In_The_Wild_Through_The_Lens_By_Mrinal_Kumar_Bandyopadhyay_-_International_Tiger_Day_Celebration_-_Science_City_-_Kolkata_2024-08-03_7520.jpg', creator: 'Gangulybiswarup', license: 'CC BY 4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0', attributionRequired: true, shareAlike: false },
  { file: 'food-drink.webp', category: 'Food & Drink', title: 'Food festival market stalls - geograph.org.uk - 8414498.jpg', sourceUrl: 'https://commons.wikimedia.org/wiki/File:Food_festival_market_stalls_-_geograph.org.uk_-_8414498.jpg', creator: 'DS Pugh', license: 'CC BY-SA 2.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/2.0', attributionRequired: true, shareAlike: true },
  { file: 'gaming.webp', category: 'Gaming', title: 'LCS Summer Split 2017 in Paris.jpg', sourceUrl: 'https://commons.wikimedia.org/wiki/File:LCS_Summer_Split_2017_in_Paris.jpg', creator: 'Exilexi', license: 'CC0', licenseUrl: 'http://creativecommons.org/publicdomain/zero/1.0/deed.en', attributionRequired: false, shareAlike: false },
  { file: 'other.webp', category: 'Other', title: 'Beach-Please-2025-crowd-main-stage-fireworks-night-wide.jpg', sourceUrl: 'https://commons.wikimedia.org/wiki/File:Beach-Please-2025-crowd-main-stage-fireworks-night-wide.jpg', creator: 'PinkBeachPlanet', license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0', attributionRequired: true, shareAlike: true },
]

/** What was changed from each original. */
export const MODIFICATIONS = 'Cropped to 3:2, resized to 1200 × 800 pixels and converted to WebP. No other changes.'
