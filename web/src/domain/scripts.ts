/**
 * A region's name in its own official script, for the moment you cross into it ("Enter Karnataka",
 * ಕರ್ನಾಟಕ). Only places with one clear official language and script are listed; the rest (English
 * official states, or several scripts in equal use) are left out rather than guessed.
 */
const NATIVE: Record<string, string> = {
  'Andhra Pradesh': 'ఆంధ్రప్రదేశ్',
  Assam: 'অসম',
  Bihar: 'बिहार',
  Chhattisgarh: 'छत्तीसगढ़',
  Delhi: 'दिल्ली',
  Goa: 'गोंय',
  Gujarat: 'ગુજરાત',
  Haryana: 'हरियाणा',
  'Himachal Pradesh': 'हिमाचल प्रदेश',
  Jharkhand: 'झारखंड',
  Karnataka: 'ಕರ್ನಾಟಕ',
  Kerala: 'കേരളം',
  'Madhya Pradesh': 'मध्य प्रदेश',
  Maharashtra: 'महाराष्ट्र',
  Odisha: 'ଓଡ଼ିଶା',
  Puducherry: 'புதுச்சேரி',
  Punjab: 'ਪੰਜਾਬ',
  Rajasthan: 'राजस्थान',
  Sikkim: 'सिक्किम',
  'Tamil Nadu': 'தமிழ்நாடு',
  Telangana: 'తెలంగాణ',
  Tripura: 'ত্রিপুরা',
  'Uttar Pradesh': 'उत्तर प्रदेश',
  Uttarakhand: 'उत्तराखंड',
  'West Bengal': 'পশ্চিমবঙ্গ',
  Bangladesh: 'বাংলাদেশ',
  Myanmar: 'မြန်မာ',
  Nepal: 'नेपाल',
  Pakistan: 'پاکستان',
};

const ALIASES: Record<string, string> = {
  'National Capital Territory of Delhi': 'Delhi',
  'NCT of Delhi': 'Delhi',
  Orissa: 'Odisha',
  Pondicherry: 'Puducherry',
};

/** The name in its own script, or undefined when it isn't listed (or is already written that way). */
export function nativeName(name: string): string | undefined {
  const key = ALIASES[name.trim()] ?? name.trim();
  const native = NATIVE[key];
  return native && native !== name ? native : undefined;
}
