import { describe, expect, it } from 'vitest';
import {
  claimFile,
  cleanArtist,
  creditLine,
  isPhotoTitle,
  mentionsPlace,
  nameKey,
  normalizeFile,
  parseTaken,
  photoCaption,
  pickArticle,
  plainText,
  rankNearby,
  readPhoto,
  toInfo,
  type PhotoRecord,
  type RawImagePage,
} from './photos';

// Shapes copied from live Commons answers, November 2026.
const lonavala: RawImagePage = {
  title: 'File:Tiger Valley Bridge view 3.jpg',
  imageinfo: [
    {
      width: 4032,
      height: 3024,
      mime: 'image/jpeg',
      thumburl:
        'https://thumb.wikimedia.org/wikipedia/commons/thumb/6/60/Tiger_Valley_Bridge_view_3.jpg/330px-Tiger_Valley_Bridge_view_3.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
      url: 'https://upload.wikimedia.org/wikipedia/commons/6/60/Tiger_Valley_Bridge_view_3.jpg?utm_source=commons.wikimedia.org',
      descriptionurl: 'https://commons.wikimedia.org/wiki/File:Tiger_Valley_Bridge_view_3.jpg',
      extmetadata: {
        ObjectName: { value: 'Tiger Valley Bridge view 3' },
        DateTimeOriginal: { value: '2026-09-26 11:19:00' },
        Artist: {
          value:
            '<a href="//commons.wikimedia.org/w/index.php?title=User:Cppfront&amp;action=edit&amp;redlink=1" class="new" title="User:Cppfront (page does not exist)">Cppfront</a>',
        },
        LicenseShortName: { value: 'CC0' },
        LicenseUrl: { value: 'http://creativecommons.org/publicdomain/zero/1.0/deed.en' },
      },
    },
  ],
  categories: [{ title: 'Category:Quality images' }],
};

const withMeta = (meta: Record<string, string>, over: Partial<NonNullable<RawImagePage['imageinfo']>[number]> = {}): RawImagePage => ({
  ...lonavala,
  imageinfo: [
    { ...lonavala.imageinfo![0]!, ...over, extmetadata: Object.fromEntries(Object.entries(meta).map(([k, value]) => [k, { value }])) },
  ],
});

describe('text from Commons metadata', () => {
  it('strips HTML, decodes entities and caps the length', () => {
    expect(plainText('<b>Chai</b> &amp; <i>tea</i>&#39;s &#x41;<br>next<td>cell</td>')).toBe("Chai & tea's A next cell");
    expect(plainText('a'.repeat(100), 10)).toBe(`${'a'.repeat(9)}…`);
    expect(plainText(undefined)).toBe('');
  });

  it('finds the author in a plain user link', () => {
    expect(cleanArtist(lonavala.imageinfo![0]!.extmetadata!.Artist!.value)).toBe('Cppfront');
    expect(cleanArtist('<a href="//commons.wikimedia.org/wiki/User:Gaurav" title="User:Gaurav">User:Gaurav</a>')).toBe('Gaurav');
    expect(cleanArtist('<a rel="nofollow" class="external text" href="https://www.flickr.com/people/132646954@N02">dronepicr</a>')).toBe('dronepicr');
  });

  it('finds the author inside a "this photo was taken by" template, not the file link before it', () => {
    const artist =
      '<table><tr><td><a href="https://upload.wikimedia.org/wikipedia/commons/6/66/East_Keylong.jpg" class="internal">This Photo</a> was taken by <a href="//commons.wikimedia.org/wiki/User:Tagooty">Timothy A. Gonsalves</a>. Feel free to use my photos <a href="mailto:t@example.org">t@example.org</a> or <a href="https://commons.wikimedia.org/w/index.php?title=User_talk:Tagooty&amp;action=edit">my talk page</a></td></tr></table>';
    expect(cleanArtist(artist)).toBe('Timothy A. Gonsalves');
  });

  it('credits the original photographer of a derived banner', () => {
    const artist =
      '<ul><li><a href="//commons.wikimedia.org/wiki/File:Amer_Fort_dusk_panorama.jpg">Amer_Fort_dusk_panorama.jpg</a>:</li></ul><table><tr><td><a href="https://upload.wikimedia.org/x.jpg"><b>This Image</b></a> was created by <a href="https://en.wikipedia.org/wiki/User:Planemad">User:PlaneMad</a>.</td></tr></table> derivative work: <a href="//commons.wikimedia.org/wiki/User:Lkcl_it">Lkcl it</a>';
    expect(cleanArtist(artist)).toBe('PlaneMad');
  });

  it('tidies "assumed" authors and falls back to plain text or "Unknown author"', () => {
    expect(
      cleanArtist(
        'No machine-readable author provided. <a href="//commons.wikimedia.org/w/index.php?title=User:Deeptrivia&amp;action=edit&amp;redlink=1">Deeptrivia</a> assumed (based on copyright claims).',
      ),
    ).toBe('Deeptrivia');
    expect(cleanArtist('<bdi><a href="https://en.wikipedia.org/wiki/en:Government_of_India">Government of India</a>\n</bdi>')).toBe('Government of India');
    expect(cleanArtist('')).toBe('Unknown author');
    expect(cleanArtist(`<span>${'Long name '.repeat(20)}</span>`).length).toBeLessThanOrEqual(60);
  });
});

describe('file names', () => {
  it('normalises the way MediaWiki titles files', () => {
    expect(normalizeFile('File:Tiger_Valley_Bridge_view_3.jpg')).toBe('Tiger Valley Bridge view 3.jpg');
    expect(normalizeFile('lonavla 06.JPG')).toBe('Lonavla 06.JPG');
  });

  it('keeps photos and drops maps, logos, signs, montages and vector art', () => {
    expect(isPhotoTitle('Tiger_Valley_Bridge_view_3.jpg')).toBe(true);
    expect(isPhotoTitle('Jaipur banner.jpg')).toBe(true);
    expect(isPhotoTitle('Signal Hill, Hampi.jpg')).toBe(true);
    expect(isPhotoTitle('Kotputli_Rajasthan_Assembly_Map.svg')).toBe(false);
    expect(isPhotoTitle('Lonavala locator map.png')).toBe(false);
    expect(isPhotoTitle('Jaipur Montage.png')).toBe(false);
    expect(isPhotoTitle('NH48 sign board.jpg')).toBe(false);
    expect(isPhotoTitle('Hampi-Plan.jpg')).toBe(false);
    expect(isPhotoTitle('Indian Railways Logo.jpg')).toBe(false);
    expect(isPhotoTitle('Waterfall.gif')).toBe(false);
  });
});

describe('parseTaken', () => {
  it('reads Commons dates, and gives up on vague ones', () => {
    expect(parseTaken('2026-09-26 11:19:00')).toBe(Date.UTC(2026, 8, 26, 11, 19, 0));
    expect(parseTaken('2006-01-03')).toBe(Date.UTC(2006, 0, 3));
    expect(parseTaken('<b>1947-present</b>')).toBeNull();
    expect(parseTaken('circa 1900')).toBeNull();
    expect(parseTaken(undefined)).toBeNull();
  });
});

describe('readPhoto', () => {
  it('reads a free photo into a credited record without tracking parameters', () => {
    const r = readPhoto(lonavala)!;
    expect(r).toMatchObject({
      file: 'Tiger Valley Bridge view 3.jpg',
      width: 4032,
      height: 3024,
      mime: 'image/jpeg',
      quality: true,
      takenMs: Date.UTC(2026, 8, 26, 11, 19, 0),
      credit: { artist: 'Cppfront', license: 'CC0', sourceUrl: 'https://commons.wikimedia.org/wiki/File:Tiger_Valley_Bridge_view_3.jpg' },
    });
    expect(r.url).not.toContain('utm_');
  });

  it('drops files without a licence, non-free files, non-photos and tiny images', () => {
    expect(readPhoto(withMeta({ Artist: 'X' }))).toBeNull();
    expect(readPhoto(withMeta({ LicenseShortName: 'Fair use', NonFree: 'true' }))).toBeNull();
    expect(readPhoto(withMeta({ LicenseShortName: 'CC BY-SA 4.0' }, { mime: 'image/svg+xml' }))).toBeNull();
    expect(readPhoto(withMeta({ LicenseShortName: 'CC BY-SA 4.0' }, { width: 160, height: 120 }))).toBeNull();
    expect(readPhoto({ title: 'File:Missing.jpg', missing: true })).toBeNull();
    expect(readPhoto(withMeta({ LicenseShortName: 'CC BY-SA 4.0' }))?.credit.artist).toBe('Unknown author');
  });
});

describe('toInfo', () => {
  it('derives a srcset capped at the original width and a tiny placeholder', () => {
    const r = readPhoto(lonavala)!;
    const info = toInfo({ ...r, width: 1024, height: 768 }, 'Photo of Lonavala');
    expect(info.alt).toBe('Photo of Lonavala');
    expect(info.srcset.split(', ').map((s) => s.split(' ')[1])).toEqual(['120w', '250w', '330w', '500w', '960w']);
    expect(info.src).toContain('/500px-');
    expect(info.tiny).toContain('/40px-');
    expect('url' in info).toBe(false);
  });
});

describe('nearby photos', () => {
  const rec = (file: string, over: Partial<PhotoRecord> = {}): PhotoRecord => ({ ...readPhoto(lonavala)!, file, quality: false, ...over });

  it('knows a place by its distinctive words', () => {
    expect(mentionsPlace('Kune falls in monsoon.jpg', 'Kune Falls')).toBe(true);
    expect(mentionsPlace('Some falls.jpg', 'Kune Falls')).toBe(false);
    expect(mentionsPlace('Triumfetta annua (8067744796).jpg', 'Kune Falls')).toBe(false);
    expect(mentionsPlace('Lēh palace.jpg', 'Leh Palace')).toBe(false); // "leh" is under four letters
    expect(mentionsPlace('Virupaksha temple at dusk.jpg', 'Virupaksha Temple')).toBe(true);
    expect(mentionsPlace('anything.jpg', undefined)).toBe(false);
  });

  it('only counts photos that name the place, or landscape Quality pictures', () => {
    const plant = { record: rec('Triumfetta annua (8067744796).jpg'), distanceM: 50 };
    expect(rankNearby([plant], 'Kune Falls')).toBeNull();
    const named = { record: rec('Kune falls 2.jpg'), distanceM: 700 };
    const qi = { record: rec('Sahyadri ridge at dawn.jpg', { quality: true }), distanceM: 300 };
    const portraitQi = { record: rec('Ridge.jpg', { quality: true, width: 2000, height: 3000 }), distanceM: 10 };
    expect(rankNearby([plant, portraitQi], 'Kune Falls')).toBeNull();
    expect(rankNearby([plant, named], 'Kune Falls')).toBe(named);
    // Quality (3) beats a name (2) at similar distances.
    expect(rankNearby([named, qi], 'Kune Falls')).toBe(qi);
    expect(rankNearby([named, qi], 'Kune Falls', new Set(['Sahyadri ridge at dawn.jpg']))).toBe(named);
    expect(rankNearby([{ record: rec('Kune falls map.jpg'), distanceM: 10 }], 'Kune Falls')).toBeNull();
  });
});

describe('finding the destination article', () => {
  const pune = { name: 'Pune', lat: 18.5204, lng: 73.8567 };

  it('names places the same way across spellings and suffixes', () => {
    expect(nameKey('Mysore (city)')).toBe('mysore');
    expect(nameKey('Leh, Ladakh')).toBe('leh');
    expect(nameKey('Lēh')).toBe('leh');
  });

  it('takes the exact article when it lies within 25 km, never a disambiguation page', () => {
    const page = { title: 'Pune', coordinates: [{ lat: 18.5211, lon: 73.8553 }], pageprops: { wikibase_item: 'Q1538' } };
    expect(pickArticle([page], pune, false)).toBe(page);
    expect(pickArticle([{ ...page, pageprops: { disambiguation: '' } }], pune, false)).toBeNull();
    expect(pickArticle([{ ...page, coordinates: [{ lat: 21.1, lon: 79.0 }] }], pune, false)).toBeNull();
    expect(pickArticle([{ title: 'Pune', missing: true }], pune, false)).toBeNull();
  });

  it('accepts a geosearch hit only when its title is the place name (old names included)', () => {
    const near = [
      { title: 'Shaniwar Wada', coordinates: [{ lat: 18.519, lon: 73.855 }] },
      { title: 'Pune (city)', coordinates: [{ lat: 18.52, lon: 73.856 }] },
    ];
    expect(pickArticle(near, pune, true)?.title).toBe('Pune (city)');
    expect(pickArticle(near.slice(0, 1), pune, true)).toBeNull();
    expect(pickArticle([{ title: 'Mysuru', coordinates: [{ lat: 12.3, lon: 76.65 }] }], { name: 'Mysore', lat: 12.29, lng: 76.64 }, true)?.title).toBe('Mysuru');
  });
});

describe('claimFile', () => {
  it('prefers the preferred statement and skips deprecated ones', () => {
    const v = (value: string, rank?: 'preferred' | 'normal' | 'deprecated') => ({ rank, mainsnak: { datavalue: { value } } });
    expect(claimFile([v('Old.jpg', 'deprecated'), v('Lonavla_06.JPG'), v('Best.jpg', 'preferred')])).toBe('Best.jpg');
    expect(claimFile([v('Old.jpg', 'deprecated'), v('Lonavla_06.JPG')])).toBe('Lonavla 06.JPG');
    expect(claimFile([])).toBeNull();
    expect(claimFile(undefined)).toBeNull();
  });
});

describe('captions and credit lines', () => {
  it('says how far away a nearby photo was taken, and nothing for a photo of the place', () => {
    expect(photoCaption({ kind: 'near', distanceM: 820 })).toBe('Photo taken 0.8 km from here');
    expect(photoCaption({ kind: 'near', distanceM: 0 })).toBe('Photo taken 0.1 km from here');
    expect(photoCaption({ kind: 'near', distanceM: 1609 }, 'imperial')).toBe('Photo taken 1 mi from here');
    expect(photoCaption({ kind: 'of' })).toBeNull();
  });

  it('writes the credit in one line', () => {
    expect(creditLine({ artist: 'Avinashkunigal', license: 'CC BY-SA 4.0', licenseUrl: null, sourceUrl: '' })).toBe('Photo: Avinashkunigal · CC BY-SA 4.0');
  });
});
