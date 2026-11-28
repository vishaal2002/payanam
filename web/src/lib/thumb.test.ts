import { describe, expect, it } from 'vitest';
import { coverSizes, isThumbUrl, snapWidth, stripUtm, thumbAt, thumbSrcset, tinyThumb } from './thumb';

describe('coverSizes', () => {
  it('widens sizes for a photo cropped at the sides', () => {
    // A 7:1 Wikivoyage banner in a 2.6:1 header.
    expect(coverSizes('480px', 7, 2.6)).toBe('calc(480px * 2.69)');
    expect(coverSizes('(min-width: 1024px) 480px, 100vw', 7, 2.6)).toBe('(min-width: 1024px) calc(480px * 2.69), calc(100vw * 2.69)');
    expect(coverSizes('(min-width: 600px) and (max-width: 900px) min(480px, 40vw), 100vw', 2, 1)).toBe(
      '(min-width: 600px) and (max-width: 900px) calc(min(480px, 40vw) * 2), calc(100vw * 2)',
    );
  });

  it('leaves sizes alone when the photo is cropped top and bottom, or not at all', () => {
    expect(coverSizes('44px', 0.75, 1)).toBe('44px');
    expect(coverSizes('100vw', 1.5, 1.5)).toBe('100vw');
  });
});

// URL shapes exactly as the APIs returned them in November 2026.
const API_THUMB =
  'https://thumb.wikimedia.org/wikipedia/commons/thumb/6/60/Tiger_Valley_Bridge_view_3.jpg/250px-Tiger_Valley_Bridge_view_3.jpg?utm_source=en.wikipedia.org&utm_campaign=api&utm_content=thumbnail';
const SVG_THUMB =
  'https://thumb.wikimedia.org/wikipedia/commons/thumb/4/41/Flag_of_India.svg/960px-Flag_of_India.svg.png?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail';
const UNSCALED =
  'https://upload.wikimedia.org/wikipedia/commons/7/72/Kamal_Mahal_Hampi.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail_unscaled';
const ENCODED =
  'https://thumb.wikimedia.org/wikipedia/commons/thumb/1/1d/Taj_Mahal_%28Edited%29.jpeg/1280px-Taj_Mahal_%28Edited%29.jpeg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail';
const TIFF_PAGE = 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Old_survey.tif/lossless-page1-500px-Old_survey.tif.png';

describe('stripUtm', () => {
  it('drops the tracking query so one image caches once', () => {
    expect(stripUtm(API_THUMB)).toBe(
      'https://thumb.wikimedia.org/wikipedia/commons/thumb/6/60/Tiger_Valley_Bridge_view_3.jpg/250px-Tiger_Valley_Bridge_view_3.jpg',
    );
    expect(stripUtm(UNSCALED)).toBe('https://upload.wikimedia.org/wikipedia/commons/7/72/Kamal_Mahal_Hampi.jpg');
  });

  it('keeps percent-encoding and other parameters, fixes protocol-relative URLs, leaves other hosts alone', () => {
    expect(stripUtm(ENCODED)).toContain('Taj_Mahal_%28Edited%29.jpeg/1280px-');
    expect(stripUtm('//upload.wikimedia.org/wikipedia/en/5/52/X.jpg?utm_source=a&page=2')).toBe(
      'https://upload.wikimedia.org/wikipedia/en/5/52/X.jpg?page=2',
    );
    expect(stripUtm('https://example.com/a.jpg?utm_source=x')).toBe('https://example.com/a.jpg?utm_source=x');
    expect(stripUtm('not a url')).toBe('not a url');
  });
});

describe('thumbAt', () => {
  it('swaps the width and keeps derived suffixes and page prefixes', () => {
    expect(thumbAt(API_THUMB, 960)).toBe(
      'https://thumb.wikimedia.org/wikipedia/commons/thumb/6/60/Tiger_Valley_Bridge_view_3.jpg/960px-Tiger_Valley_Bridge_view_3.jpg',
    );
    expect(thumbAt(SVG_THUMB, 120)).toBe('https://thumb.wikimedia.org/wikipedia/commons/thumb/4/41/Flag_of_India.svg/120px-Flag_of_India.svg.png');
    expect(thumbAt(TIFF_PAGE, 1280)).toBe(
      'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Old_survey.tif/lossless-page1-1280px-Old_survey.tif.png',
    );
  });

  it('refuses an original file', () => {
    expect(isThumbUrl(UNSCALED)).toBe(false);
    expect(thumbAt(UNSCALED, 330)).toBeNull();
    expect(isThumbUrl(API_THUMB)).toBe(true);
  });
});

describe('snapWidth', () => {
  it('rounds up to a width the thumbnailer serves, never past 1920', () => {
    expect(snapWidth(160)).toBe(250);
    expect(snapWidth(330)).toBe(330);
    expect(snapWidth(400)).toBe(500);
    expect(snapWidth(1)).toBe(20);
    expect(snapWidth(5000)).toBe(1920);
  });
});

describe('thumbSrcset', () => {
  it('offers the standard ladder up to (not including) the original width', () => {
    const s = thumbSrcset(API_THUMB, 4032);
    expect(s.widths).toEqual([120, 250, 330, 500, 960, 1280, 1920]);
    expect(s.srcset.split(', ')[0]).toBe(
      'https://thumb.wikimedia.org/wikipedia/commons/thumb/6/60/Tiger_Valley_Bridge_view_3.jpg/120px-Tiger_Valley_Bridge_view_3.jpg 120w',
    );
    expect(s.src).toContain('/500px-');
    expect(s.srcset).not.toContain('utm_');
  });

  it('caps at the original width, since rasters are never upscaled', () => {
    const s = thumbSrcset(API_THUMB, 1024);
    expect(s.widths).toEqual([120, 250, 330, 500, 960]);
    expect(thumbSrcset(API_THUMB, 960).widths).toEqual([120, 250, 330, 500]);
  });

  it('honours a custom width list', () => {
    expect(thumbSrcset(API_THUMB, 4032, [1920, 960, 1280]).widths).toEqual([960, 1280, 1920]);
    expect(thumbSrcset(API_THUMB, 4032, [1280, 1920]).src).toContain('/1280px-');
  });

  it('falls back to the original when it is too small to resize', () => {
    expect(thumbSrcset(UNSCALED, 1024)).toEqual({
      src: 'https://upload.wikimedia.org/wikipedia/commons/7/72/Kamal_Mahal_Hampi.jpg',
      srcset: 'https://upload.wikimedia.org/wikipedia/commons/7/72/Kamal_Mahal_Hampi.jpg 1024w',
      widths: [1024],
    });
    expect(thumbSrcset(API_THUMB, 100).widths).toEqual([100]);
  });
});

describe('tinyThumb', () => {
  it('gives a 40 px placeholder when the file is bigger than that', () => {
    expect(tinyThumb(API_THUMB, 4032)).toContain('/40px-');
    expect(tinyThumb(API_THUMB, 30)).toBeNull();
    expect(tinyThumb(UNSCALED, 1024)).toBeNull();
  });
});
