export type Config = { bits: number; page: number; pte: number; physical: number };
export const defaults: Config = { bits: 32, page: 4096, pte: 4, physical: 34 };

export function invalid(config: Config) {
  const { bits, page, pte, physical } = config;
  if (![bits, page, pte, physical].every(Number.isInteger)) return "Enter whole numbers for all four settings.";
  if (bits < 2 || bits > 48 || physical < 2 || physical > 52)
    return "Use 2–48 virtual address bits and 2–52 physical address bits.";
  if (page < 2 || pte < 1 || !Number.isInteger(Math.log2(page)) || !Number.isInteger(Math.log2(pte)))
    return "Page and PTE sizes must be powers of two in bytes.";
  if (pte >= page) return "At least two PTEs must fit in a table page.";
  if (Math.log2(page) >= Math.min(bits, physical)) return "Each address space needs room for at least two pages.";
  if (physical - Math.log2(page) + 1 > pte * 8)
    return "Increase the PTE size or reduce physical address bits. Each entry must fit a frame number and a valid bit.";
}

export function layout(config: Config, requestedLevels?: number) {
  const reason = invalid(config);
  if (reason) throw new RangeError(reason);
  const { bits, page, pte, physical } = config;
  const offset = Math.log2(page);
  const vpnBits = bits - offset;
  const fanout = page / pte;
  const indexBits = Math.log2(fanout);
  const minimumLevels = Math.ceil(vpnBits / indexBits);
  const levels = requestedLevels ?? minimumLevels;
  if (!Number.isInteger(levels) || levels < minimumLevels || levels > vpnBits)
    throw new RangeError(`Choose between ${minimumLevels} and ${vpnBits} levels.`);

  // Minimum-depth tables fill the lower levels first. Extra levels spread the
  // VPN bits evenly, with any wider indices at the bottom of the tree.
  let remaining = vpnBits;
  const indices = Array.from({length: levels}, (_, i) => {
    const width = levels === minimumLevels
      ? remaining - (levels - i - 1) * indexBits
      : Math.floor(remaining / (levels - i));
    const span = 2 ** remaining;
    // Each distinct higher-level prefix needs one table page, including the root.
    const tables = 2 ** (vpnBits - remaining);
    remaining -= width;
    return { shift: remaining, width, span, tables, allocatedBytes: tables * page };
  });
  const tablePages = indices.reduce((sum, level) => sum + level.tables, 0);
  const pages = 2 ** vpnBits;
  const leafEntries = indices[levels - 1].span;
  return { ...config, offset, vpnBits, fanout, indexBits, minimumLevels, levels, indices, pages,
    tablePages, allocatedBytes: tablePages * page, minimumMappedBytes: levels * page,
    frames: 2 ** (physical - offset), linear: pages * pte, leafEntries, chunks: pages / leafEntries };
}

export type Layout = ReturnType<typeof layout>;
export type Pages = Map<number, number>;

// A table is identified by its level and the VPN prefix shared by its pages.
// Empty address ranges require no arrays, even for wide virtual addresses.
export function tree(spec: Layout, pages: Pages, va: number) {
  if (!Number.isInteger(va) || va < 0 || va >= 2 ** spec.bits) throw new RangeError("Address outside virtual space.");
  const vpn = Math.floor(va / spec.page);
  const offset = va % spec.page;
  const path = spec.indices.map(({ shift, width, span }, level) => {
    const prefix = Math.floor(vpn / span);
    const index = Math.floor(vpn / 2 ** shift) % 2 ** width;
    const tables = new Set<number>();
    if (!level) tables.add(0);
    for (const mapped of pages.keys()) tables.add(Math.floor(mapped / span));
    return { index, prefix, tables, exists: tables.has(prefix), width, span };
  });
  const count = path.reduce((total, item) => total + item.tables.size, 0);
  const missing = path.filter(item => !item.exists).length;
  const pfn = pages.get(vpn);
  const pa = pfn === undefined ? null : pfn * spec.page + offset;
  return { path, vpn, offset, count, missing, pa, pfn };
}
