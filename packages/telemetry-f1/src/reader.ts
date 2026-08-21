/**
 * Bounds-checked little-endian cursor.
 *
 * Ingest parses bytes that arrive from a user-controlled bridge, so every read is
 * checked. A malformed datagram must produce `null`, never an exception that could take
 * the ingest loop down or a silent out-of-bounds read.
 */
export class Reader {
  private readonly dv: DataView;
  private off: number;

  constructor(
    private readonly bytes: Uint8Array,
    start = 0,
  ) {
    this.dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.off = start;
  }

  get offset(): number {
    return this.off;
  }

  set offset(v: number) {
    this.off = v;
  }

  get remaining(): number {
    return this.bytes.byteLength - this.off;
  }

  private need(n: number): boolean {
    return this.off + n <= this.bytes.byteLength;
  }

  u8(): number {
    if (!this.need(1)) throw new RangeError("apexlab/f1: read past end");
    return this.dv.getUint8(this.off++);
  }
  i8(): number {
    if (!this.need(1)) throw new RangeError("apexlab/f1: read past end");
    return this.dv.getInt8(this.off++);
  }
  u16(): number {
    if (!this.need(2)) throw new RangeError("apexlab/f1: read past end");
    const v = this.dv.getUint16(this.off, true);
    this.off += 2;
    return v;
  }
  i16(): number {
    if (!this.need(2)) throw new RangeError("apexlab/f1: read past end");
    const v = this.dv.getInt16(this.off, true);
    this.off += 2;
    return v;
  }
  u32(): number {
    if (!this.need(4)) throw new RangeError("apexlab/f1: read past end");
    const v = this.dv.getUint32(this.off, true);
    this.off += 4;
    return v;
  }
  u64(): bigint {
    if (!this.need(8)) throw new RangeError("apexlab/f1: read past end");
    const v = this.dv.getBigUint64(this.off, true);
    this.off += 8;
    return v;
  }
  f32(): number {
    if (!this.need(4)) throw new RangeError("apexlab/f1: read past end");
    const v = this.dv.getFloat32(this.off, true);
    this.off += 4;
    return v;
  }
  /** C++ `double` — only the Final Classification packet's m_totalRaceTime uses this. */
  f64(): number {
    if (!this.need(8)) throw new RangeError("apexlab/f1: read past end");
    const v = this.dv.getFloat64(this.off, true);
    this.off += 8;
    return v;
  }
  skip(n: number): void {
    this.off += n;
  }
  /** Fixed-width, NUL-terminated UTF-8 string. */
  str(width: number): string {
    if (!this.need(width)) throw new RangeError("apexlab/f1: read past end");
    const slice = this.bytes.subarray(this.off, this.off + width);
    this.off += width;
    let end = slice.indexOf(0);
    if (end < 0) end = slice.length;
    return new TextDecoder("utf-8", { fatal: false }).decode(slice.subarray(0, end));
  }
  u8s(n: number): number[] {
    const out: number[] = [];
    for (let i = 0; i < n; i++) out.push(this.u8());
    return out;
  }
  u16s(n: number): number[] {
    const out: number[] = [];
    for (let i = 0; i < n; i++) out.push(this.u16());
    return out;
  }
  f32s(n: number): number[] {
    const out: number[] = [];
    for (let i = 0; i < n; i++) out.push(this.f32());
    return out;
  }
}
