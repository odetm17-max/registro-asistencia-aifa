import { describe, expect, it } from 'vitest';
import {
  MAX_PHOTO_BYTES,
  dataUrlByteSize,
  fitWithin,
  isAcceptableJpegDataUrl,
  prepareJpegPhoto,
} from './imageProcessing';

const b64 = (bytes: number) => Buffer.alloc(bytes, 1).toString('base64');

describe('fitWithin', () => {
  it('scales down keeping the aspect ratio and never enlarges', () => {
    expect(fitWithin(4000, 3000, 1600)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(1200, 4800, 1600)).toEqual({ width: 400, height: 1600 });
    expect(fitWithin(400, 300, 1600)).toEqual({ width: 400, height: 300 });
    expect(fitWithin(0, 300)).toEqual({ width: 0, height: 0 });
  });
});

describe('dataUrlByteSize / isAcceptableJpegDataUrl', () => {
  it('measures the decoded size of the base64 payload', () => {
    expect(dataUrlByteSize(`data:image/jpeg;base64,${b64(1000)}`)).toBe(1000);
    expect(dataUrlByteSize(`data:image/jpeg;base64,${b64(1001)}`)).toBe(1001);
  });

  it('accepts only JPEG data URLs within the 2 MB limit', () => {
    expect(isAcceptableJpegDataUrl(`data:image/jpeg;base64,${b64(1000)}`)).toBe(true);
    expect(isAcceptableJpegDataUrl(`data:image/webp;base64,${b64(1000)}`)).toBe(false);
    expect(isAcceptableJpegDataUrl(`data:image/jpeg;base64,${b64(MAX_PHOTO_BYTES + 1)}`)).toBe(false);
  });

  it('returns an acceptable JPEG unchanged (kiosk captures)', async () => {
    const photo = `data:image/jpeg;base64,${b64(500)}`;
    await expect(prepareJpegPhoto(photo)).resolves.toBe(photo);
  });
});
