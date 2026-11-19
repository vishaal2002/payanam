/**
 * Indian cities that people still call by an older or anglicised name, while OpenStreetMap (and so
 * the place search) lists them under the current official one. Searching "Mangalore" otherwise finds
 * a hamlet called Mangalore near Badami, 400 km from the city. Only well-documented official renamings
 * are listed; anything unsure is left for the search to handle as typed.
 */
const RENAMED: Record<string, string> = {
  allahabad: 'Prayagraj',
  bangalore: 'Bengaluru',
  baroda: 'Vadodara',
  belgaum: 'Belagavi',
  bellary: 'Ballari',
  benares: 'Varanasi',
  bijapur: 'Vijayapura',
  bombay: 'Mumbai',
  calcutta: 'Kolkata',
  calicut: 'Kozhikode',
  cochin: 'Kochi',
  gulbarga: 'Kalaburagi',
  gurgaon: 'Gurugram',
  hubli: 'Hubballi',
  madras: 'Chennai',
  mangalore: 'Mangaluru',
  mysore: 'Mysuru',
  pondicherry: 'Puducherry',
  poona: 'Pune',
  shimoga: 'Shivamogga',
  simla: 'Shimla',
  tanjore: 'Thanjavur',
  trichy: 'Tiruchirappalli',
  trivandrum: 'Thiruvananthapuram',
  tumkur: 'Tumakuru',
};

/**
 * The query with a leading old city name swapped for the current one ("Mangalore" to "Mangaluru",
 * "bangalore airport" to "Bengaluru airport"). Only a whole first word is swapped, so a partly typed
 * name, or a place that merely starts the same way, is searched as typed.
 */
export function currentPlaceName(query: string): string {
  const q = query.trim();
  const m = /^([a-z]+)(?=$|[\s,])/i.exec(q);
  const now = m ? RENAMED[m[1]!.toLowerCase()] : undefined;
  return now ? now + q.slice(m![1]!.length) : q;
}

/** Tiny settlements go after towns and cities with the same name, keeping the search's order otherwise. */
const SMALL = new Set(['hamlet', 'isolated_dwelling', 'farm', 'allotments']);
export const placeWeight = (osmValue: string | undefined) => (osmValue && SMALL.has(osmValue) ? 1 : 0);
