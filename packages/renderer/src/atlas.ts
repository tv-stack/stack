/** A rectangle in an atlas page, in texels. */
export interface AtlasRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Shelf {
  y: number;
  h: number;
  /** Next free x. */
  x: number;
  /** Rectangles still in use on the shelf. */
  live: number;
  /** Freed spans left of `x`, reused before the shelf grows: [x, width] pairs. */
  holes: number[];
}

/**
 * A shelf packer: rows ("shelves") of rectangles of about the same height. A freed rectangle
 * leaves a hole its shelf reuses; an empty shelf is reused for any height that fits, and empty
 * shelves at the top give their height back. Good for many images of a few sizes (posters,
 * thumbnails) and for text lines.
 */
export class ShelfPacker {
  declare readonly width: number;
  declare readonly height: number;
  declare shelves: Shelf[];
  /** Rectangles in use. */
  declare live: number;

  constructor(width: number, height: number) {
    (this as { width: number }).width = width;
    (this as { height: number }).height = height;
    this.shelves = [];
    this.live = 0;
  }

  /** A free rectangle of `w` x `h`, or `undefined` when the page has no room. */
  alloc(w: number, h: number): AtlasRect | undefined {
    if (w > this.width || h > this.height) return undefined;
    let best: Shelf | undefined;
    // A hole in a shelf of a fitting height first.
    for (const s of this.shelves) {
      if (s.h < h || s.h > h * 1.5 + 2) continue;
      for (let i = 0; i < s.holes.length; i += 2) {
        const hw = s.holes[i + 1]!;
        if (hw < w) continue;
        const x = s.holes[i]!;
        if (hw === w) s.holes.splice(i, 2);
        else {
          s.holes[i] = x + w;
          s.holes[i + 1] = hw - w;
        }
        s.live++;
        this.live++;
        return { x, y: s.y, w, h };
      }
    }
    for (const s of this.shelves) {
      // A shelf at most 1.5 times as tall as the rectangle, with room on its right.
      if (s.h >= h && s.h <= h * 1.5 + 2 && this.width - s.x >= w && (!best || s.h < best.h)) best = s;
    }
    if (!best) {
      // An empty shelf of any height that fits is reset to this height if it is the last one.
      const top = this.shelves.length ? this.shelves[this.shelves.length - 1]! : undefined;
      const y = top ? top.y + top.h : 0;
      if (y + h <= this.height) {
        best = { y, h, x: 0, live: 0, holes: [] };
        this.shelves.push(best);
      } else {
        for (const s of this.shelves) if (s.live === 0 && s.h >= h) best = s;
        if (!best) return undefined;
        best.x = 0;
        best.holes = [];
      }
    }
    const r = { x: best.x, y: best.y, w, h };
    best.x += w;
    best.live++;
    this.live++;
    return r;
  }

  /** Frees a rectangle `alloc` gave. */
  free(r: AtlasRect): void {
    for (let i = 0; i < this.shelves.length; i++) {
      const s = this.shelves[i]!;
      if (r.y !== s.y) continue;
      s.live--;
      this.live--;
      if (r.x + r.w === s.x) {
        // The rightmost: the shelf shrinks, and so does a hole that now ends at its end.
        s.x = r.x;
        for (let j = 0; j < s.holes.length; j += 2) {
          if (s.holes[j]! + s.holes[j + 1]! === s.x) {
            s.x = s.holes[j]!;
            s.holes.splice(j, 2);
            j = -2;
          }
        }
      } else s.holes.push(r.x, r.w);
      if (s.live === 0) {
        s.x = 0;
        s.holes = [];
        // Empty shelves on top give their height back.
        while (this.shelves.length && this.shelves[this.shelves.length - 1]!.live === 0) this.shelves.pop();
      }
      return;
    }
  }
}

/** A texture of the cache: an atlas page (a shelf packer) or a page of one big image. */
export interface Page<T> {
  readonly id: number;
  /** The backend's texture. */
  texture: T;
  readonly width: number;
  readonly height: number;
  /** `undefined` for a page of one image. */
  readonly packer: ShelfPacker | undefined;
  /** Bytes the texture takes. */
  readonly bytes: number;
  /** Texture unit the page is drawn from (kept, so vertex data never changes with batches). */
  unit: number;
  /** Entries on the page. */
  entries: number;
}

/** An image or a text line in the cache. */
export interface Entry<T> {
  readonly key: string;
  page: Page<T>;
  /** Where it is on the page, without the padding. */
  rect: AtlasRect;
  /** The last frame it was drawn in. */
  used: number;
  /** Set while the entry is in the display list (drawn every frame until it changes). */
  inList: boolean;
  /** Called when the entry is evicted. */
  onEvict: (() => void) | undefined;
}

/** What the cache needs from the GPU: make and delete textures. */
export interface TextureBackend<T> {
  create(width: number, height: number): T;
  delete(texture: T): void;
}

/** Options of {@link TextureCache}. */
export interface TextureCacheOptions {
  /** Size of an atlas page. Default 2048. */
  pageSize?: number;
  /** Bytes per texel (4 for RGBA, 1 for alpha). Default 4. */
  bytesPerPixel?: number;
  /** Bytes of textures to keep. Past it, entries not drawn lately are evicted, least recently used first. */
  budget?: number;
  /** Texels left empty around each entry so filtering does not bleed. Default 1. */
  padding?: number;
  /** An entry wider or taller than this gets its own page. Default half the page size. */
  ownPage?: number;
  /** Texture units the pages are spread over: `unitBase` to `unitBase + units - 1`. Default 0 and 8. */
  units?: number;
  /** The first texture unit of the cache's pages. Default 0. */
  unitBase?: number;
  /** An entry drawn within this many frames is never evicted. Default 2. */
  keepFrames?: number;
}

let pageIds = 0;

/**
 * Textures for images or text: shelf-packed atlas pages, and pages of their own for big images,
 * within a byte budget. When adding would go past the budget, entries not drawn in the last
 * `keepFrames` frames are evicted, least recently used first; an empty page is deleted. When
 * everything is recent, the budget is exceeded rather than evicting what is on the screen
 * (`over` says so).
 */
export class TextureCache<T> {
  declare readonly pages: Page<T>[];
  declare readonly entries: Map<string, Entry<T>>;
  declare bytes: number;
  declare budget: number;
  declare evictions: number;
  /** Whether the cache had to go over its budget (everything was recent). */
  declare over: boolean;
  declare backend: TextureBackend<T>;
  declare pageSize: number;
  declare bpp: number;
  declare padding: number;
  declare ownPage: number;
  declare units: number;
  declare unitBase: number;
  declare keepFrames: number;

  constructor(backend: TextureBackend<T>, options: TextureCacheOptions = {}) {
    (this as { pages: Page<T>[] }).pages = [];
    (this as { entries: Map<string, Entry<T>> }).entries = new Map();
    this.backend = backend;
    this.pageSize = options.pageSize || 2048;
    this.bpp = options.bytesPerPixel || 4;
    this.budget = options.budget === undefined ? Infinity : options.budget;
    this.padding = options.padding === undefined ? 1 : options.padding;
    this.ownPage = options.ownPage || this.pageSize / 2;
    this.units = options.units || 8;
    this.unitBase = options.unitBase || 0;
    this.keepFrames = options.keepFrames === undefined ? 2 : options.keepFrames;
    this.bytes = 0;
    this.evictions = 0;
    this.over = false;
  }

  get(key: string): Entry<T> | undefined {
    return this.entries.get(key);
  }

  /**
   * Room for a `w` x `h` entry drawn at `frame`. Evicts as the budget asks. The caller uploads
   * the pixels to `entry.page.texture` at `entry.rect`.
   */
  add(key: string, w: number, h: number, frame: number): Entry<T> {
    const old = this.entries.get(key);
    if (old) this.evict(old);
    const own = w > this.ownPage || h > this.ownPage;
    const pw = w + 2 * this.padding;
    const ph = h + 2 * this.padding;
    const need = own ? w * h * this.bpp : 0;
    // Make room first when a new page (or an own page) would go past the budget.
    let place = own ? undefined : this.tryPack(pw, ph);
    if (!place) {
      const bytes = own ? need : this.pageSize * this.pageSize * this.bpp;
      while (this.bytes + bytes > this.budget) {
        if (!this.evictOne(frame)) break;
        if (!own) {
          place = this.tryPack(pw, ph);
          if (place) break;
        }
      }
      if (!place) {
        const page = own ? this.newPage(w, h, false) : this.newPage(this.pageSize, this.pageSize, true);
        const rect = own ? { x: 0, y: 0, w, h } : page.packer!.alloc(pw, ph);
        if (!rect) throw new Error(`An entry of ${w}x${h} does not fit a page of ${this.pageSize}.`);
        place = { page, rect };
      }
    }
    this.over = this.bytes > this.budget;
    const pad = place.page.packer ? this.padding : 0;
    const entry: Entry<T> = {
      key,
      page: place.page,
      rect: { x: place.rect.x + pad, y: place.rect.y + pad, w, h },
      used: frame,
      inList: false,
      onEvict: undefined,
    };
    place.page.entries++;
    this.entries.set(key, entry);
    return entry;
  }

  /** Evicts entries not drawn lately until the cache is within its budget. */
  trim(frame: number): void {
    while (this.bytes > this.budget && this.evictOne(frame)) {}
    this.over = this.bytes > this.budget;
  }

  /** Removes an entry; deletes its page when it was the last one there. */
  evict(entry: Entry<T>): void {
    if (this.entries.get(entry.key) !== entry) return;
    this.entries.delete(entry.key);
    const page = entry.page;
    page.entries--;
    if (page.packer) {
      const p = this.padding;
      page.packer.free({ x: entry.rect.x - p, y: entry.rect.y - p, w: entry.rect.w + 2 * p, h: entry.rect.h + 2 * p });
    }
    if (page.entries === 0) this.deletePage(page);
    this.evictions++;
    if (entry.onEvict) entry.onEvict();
  }

  /** Deletes every page and entry (context loss). The `onEvict` callbacks run. */
  reset(): void {
    const all: Entry<T>[] = [];
    this.entries.forEach((e) => all.push(e));
    for (const e of all) this.evict(e);
    for (const p of this.pages.slice()) this.deletePage(p);
  }

  private tryPack(w: number, h: number): { page: Page<T>; rect: AtlasRect } | undefined {
    for (const page of this.pages) {
      if (!page.packer) continue;
      const rect = page.packer.alloc(w, h);
      if (rect) return { page, rect };
    }
    return undefined;
  }

  // The least recently used entry that was not drawn in the last `keepFrames` frames.
  private evictOne(frame: number): boolean {
    let lru: Entry<T> | undefined;
    this.entries.forEach((e) => {
      if (e.inList || e.used > frame - this.keepFrames) return;
      if (!lru || e.used < lru.used) lru = e;
    });
    if (!lru) return false;
    this.evict(lru);
    return true;
  }

  private newPage(w: number, h: number, atlas: boolean): Page<T> {
    // The unit used by the fewest pages, so pages drawn together rarely share one.
    const count: number[] = [];
    for (let u = 0; u < this.units; u++) count.push(0);
    for (const p of this.pages) count[p.unit - this.unitBase]!++;
    let unit = 0;
    for (let u = 1; u < this.units; u++) if (count[u]! < count[unit]!) unit = u;
    const page: Page<T> = {
      id: ++pageIds,
      texture: this.backend.create(w, h),
      width: w,
      height: h,
      packer: atlas ? new ShelfPacker(w, h) : undefined,
      bytes: w * h * this.bpp,
      unit: this.unitBase + unit,
      entries: 0,
    };
    this.pages.push(page);
    this.bytes += page.bytes;
    return page;
  }

  private deletePage(page: Page<T>): void {
    const i = this.pages.indexOf(page);
    if (i < 0) return;
    this.pages.splice(i, 1);
    this.bytes -= page.bytes;
    this.backend.delete(page.texture);
  }
}
