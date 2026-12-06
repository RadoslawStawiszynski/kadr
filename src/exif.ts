// Minimal EXIF reader (own implementation): JPEG APP1, PNG eXIf and WebP EXIF chunks, TIFF IFD parsing.
// Used only to *show* the user what a file carries before export; the export itself drops
// all metadata because the encoder only ever receives raw pixels.

export interface ExifEntry {
  group: 'camera' | 'shot' | 'time' | 'gps' | 'other';
  label: string;
  value: string;
  sensitive: boolean; // identifies the person, device or place
}

export interface ExifInfo {
  format: 'jpeg' | 'png' | 'webp' | 'other';
  hasExif: boolean;
  exifBytes: number;
  tagCount: number;
  entries: ExifEntry[];
  gps: { lat: number; lon: number } | null;
  extras: string[]; // other metadata containers found: XMP, IPTC, ICC, text chunks
}

const TYPE_SIZE: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8 };

interface Tag {
  type: number;
  count: number;
  off: number; // absolute offset of the value bytes
}

class Tiff {
  private view: DataView;
  private le: boolean;
  constructor(
    private buf: Uint8Array,
    private base: number,
  ) {
    this.view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    const bom = String.fromCharCode(buf[base]!, buf[base + 1]!);
    if (bom !== 'II' && bom !== 'MM') throw new Error('bad TIFF byte order');
    this.le = bom === 'II';
    if (this.u16(base + 2) !== 42) throw new Error('bad TIFF magic');
  }
  u16(o: number): number {
    return this.view.getUint16(o, this.le);
  }
  u32(o: number): number {
    return this.view.getUint32(o, this.le);
  }
  firstIfd(): number {
    return this.base + this.u32(this.base + 4);
  }
  ifdPointer(rel: number): number {
    return this.base + rel;
  }
  /** Reads an IFD as tag -> descriptor. */
  ifd(at: number): Map<number, Tag> {
    const out = new Map<number, Tag>();
    if (at < 0 || at + 2 > this.buf.length) return out;
    const n = this.u16(at);
    for (let i = 0; i < n && i < 512; i++) {
      const e = at + 2 + i * 12;
      if (e + 12 > this.buf.length) break;
      const type = this.u16(e + 2);
      const count = this.u32(e + 4);
      const size = (TYPE_SIZE[type] ?? 1) * count;
      const off = size <= 4 ? e + 8 : this.base + this.u32(e + 8);
      if (off + size > this.buf.length) continue;
      out.set(this.u16(e), { type, count, off });
    }
    return out;
  }
  num(t: Tag, i = 0): number {
    const o = t.off;
    switch (t.type) {
      case 1:
      case 7:
        return this.buf[o + i]!;
      case 3:
        return this.u16(o + i * 2);
      case 4:
        return this.u32(o + i * 4);
      case 5: {
        const d = this.u32(o + i * 8 + 4);
        return d === 0 ? 0 : this.u32(o + i * 8) / d;
      }
      case 9:
        return this.view.getInt32(o + i * 4, this.le);
      case 10: {
        const d = this.view.getInt32(o + i * 8 + 4, this.le);
        return d === 0 ? 0 : this.view.getInt32(o + i * 8, this.le) / d;
      }
      default:
        return NaN;
    }
  }
  str(t: Tag): string {
    const bytes = this.buf.subarray(t.off, t.off + t.count);
    const end = bytes.indexOf(0);
    return new TextDecoder('utf-8', { fatal: false })
      .decode(end >= 0 ? bytes.subarray(0, end) : bytes)
      .trim();
  }
}

function dms(t: Tiff, tag: Tag | undefined, ref: string | undefined): number | null {
  if (!tag || tag.count < 3) return null;
  const v = t.num(tag, 0) + t.num(tag, 1) / 60 + t.num(tag, 2) / 3600;
  if (!Number.isFinite(v)) return null;
  return ref === 'S' || ref === 'W' ? -v : v;
}

const ORIENT = ['', '0°', 'mirror', '180°', 'mirror vertical', 'transpose', '90° CW', 'transverse', '90° CCW'];

function parseTiff(buf: Uint8Array, base: number): Pick<ExifInfo, 'entries' | 'gps' | 'tagCount'> {
  const t = new Tiff(buf, base);
  const entries: ExifEntry[] = [];
  const push = (group: ExifEntry['group'], label: string, value: string, sensitive = false) => {
    if (value !== '') entries.push({ group, label, value, sensitive });
  };
  const ifd0 = t.ifd(t.firstIfd());
  let tagCount = ifd0.size;
  const s = (m: Map<number, Tag>, id: number) => {
    const tag = m.get(id);
    return tag ? t.str(tag) : '';
  };
  const n = (m: Map<number, Tag>, id: number) => {
    const tag = m.get(id);
    return tag ? t.num(tag) : NaN;
  };
  push('camera', 'Make', s(ifd0, 0x010f));
  push('camera', 'Model', s(ifd0, 0x0110));
  push('camera', 'Software', s(ifd0, 0x0131));
  push('other', 'Artist', s(ifd0, 0x013b), true);
  push('other', 'Copyright', s(ifd0, 0x8298), true);
  push('time', 'DateTime', s(ifd0, 0x0132), true);
  const o = n(ifd0, 0x0112);
  if (Number.isFinite(o) && o > 1) push('other', 'Orientation', ORIENT[o] ?? String(o));

  const exifPtr = ifd0.get(0x8769);
  if (exifPtr) {
    const ex = t.ifd(t.ifdPointer(t.num(exifPtr)));
    tagCount += ex.size;
    push('time', 'DateTimeOriginal', s(ex, 0x9003), true);
    const et = n(ex, 0x829a);
    if (Number.isFinite(et) && et > 0) push('shot', 'ExposureTime', et < 1 ? `1/${Math.round(1 / et)} s` : `${et} s`);
    const fn = n(ex, 0x829d);
    if (Number.isFinite(fn)) push('shot', 'FNumber', `f/${fn.toFixed(1)}`);
    const iso = n(ex, 0x8827);
    if (Number.isFinite(iso)) push('shot', 'ISO', String(iso));
    const fl = n(ex, 0x920a);
    if (Number.isFinite(fl)) push('shot', 'FocalLength', `${fl.toFixed(1)} mm`);
    push('camera', 'LensModel', s(ex, 0xa434));
    push('camera', 'BodySerialNumber', s(ex, 0xa431), true);
    push('camera', 'LensSerialNumber', s(ex, 0xa435), true);
    push('other', 'CameraOwnerName', s(ex, 0xa430), true);
  }

  let gps: ExifInfo['gps'] = null;
  const gpsPtr = ifd0.get(0x8825);
  if (gpsPtr) {
    const g = t.ifd(t.ifdPointer(t.num(gpsPtr)));
    tagCount += g.size;
    const lat = dms(t, g.get(2), s(g, 1));
    const lon = dms(t, g.get(4), s(g, 3));
    if (lat !== null && lon !== null) {
      gps = { lat, lon };
      push('gps', 'GPSLatitude', lat.toFixed(5), true);
      push('gps', 'GPSLongitude', lon.toFixed(5), true);
    }
    const alt = n(g, 6);
    if (Number.isFinite(alt)) push('gps', 'GPSAltitude', `${alt.toFixed(0)} m`, true);
  }
  return { entries, gps, tagCount };
}

const ascii = (b: Uint8Array, o: number, n: number) => String.fromCharCode(...b.subarray(o, o + n));

export function readExif(bytes: Uint8Array): ExifInfo {
  const info: ExifInfo = { format: 'other', hasExif: false, exifBytes: 0, tagCount: 0, entries: [], gps: null, extras: [] };
  const take = (tiffStart: number, len: number) => {
    try {
      const r = parseTiff(bytes, tiffStart);
      Object.assign(info, r, { hasExif: true, exifBytes: len });
    } catch {
      info.hasExif = true; // present but not parseable
      info.exifBytes = len;
    }
  };

  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    info.format = 'jpeg';
    let p = 2;
    while (p + 4 < bytes.length && bytes[p] === 0xff) {
      const marker = bytes[p + 1]!;
      if (marker === 0xda || marker === 0xd9) break; // start of scan / end
      const len = (bytes[p + 2]! << 8) | bytes[p + 3]!;
      const body = p + 4;
      if (marker === 0xe1) {
        if (ascii(bytes, body, 6) === 'Exif\0\0') take(body + 6, len);
        else if (ascii(bytes, body, 28).startsWith('http://ns.adobe.com/xap/1.0/')) info.extras.push('XMP');
      } else if (marker === 0xe2 && ascii(bytes, body, 11) === 'ICC_PROFILE') info.extras.push('ICC');
      else if (marker === 0xed) info.extras.push('IPTC/Photoshop');
      p += 2 + len;
    }
  } else if (ascii(bytes, 1, 3) === 'PNG') {
    info.format = 'png';
    let p = 8;
    while (p + 12 <= bytes.length) {
      const len = new DataView(bytes.buffer, bytes.byteOffset + p, 4).getUint32(0);
      const type = ascii(bytes, p + 4, 4);
      if (type === 'eXIf') take(p + 8, len);
      else if (type === 'iTXt' || type === 'tEXt' || type === 'zTXt') {
        const key = ascii(bytes, p + 8, Math.min(20, len));
        info.extras.push(key.startsWith('XML:com.adobe.xmp') ? 'XMP' : 'text');
      } else if (type === 'iCCP') info.extras.push('ICC');
      if (type === 'IDAT' || type === 'IEND') break;
      p += 12 + len;
    }
  } else if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') {
    info.format = 'webp';
    let p = 12;
    while (p + 8 <= bytes.length) {
      const type = ascii(bytes, p, 4);
      const len = new DataView(bytes.buffer, bytes.byteOffset + p + 4, 4).getUint32(0, true);
      if (type === 'EXIF') {
        const skip = ascii(bytes, p + 8, 6) === 'Exif\0\0' ? 6 : 0;
        take(p + 8 + skip, len);
      } else if (type === 'XMP ') info.extras.push('XMP');
      else if (type === 'ICCP') info.extras.push('ICC');
      p += 8 + len + (len & 1);
    }
  }
  info.extras = [...new Set(info.extras)];
  return info;
}
