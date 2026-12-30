export type Mode = "linear" | "sv32";
export type Access = "Read" | "Write" | "Execute";
export const permissions = ["R", "RW", "RX", "RWX", "X"] as const;
export type Mapping = { pfn: number; rights: typeof permissions[number]; user: boolean };
export type Entry = Mapping & { asid: number; vpn: number; slot: number };
export const tlbSlots = [0, 1, 2, 3];
export type Memory = {
  tables: Map<number, Mapping>[];
  tlb: Entry[];
  hits: number;
  misses: number;
};
export type Query = { pid: number; va: number; access: Access };
export const pids = [1, 2, 3, 4];
export const pageSize = (mode: Mode) => mode === "linear" ? 1024 : 4096;
export const hex = (value: number, width = 8) => "0x" + value.toString(16).toUpperCase().padStart(width, "0");
export const base = (mode: Mode, pid: number) => mode === "linear" ? (pid - 1) * 256 : (255 + pid) * 4096;
// Reserve a distinct frame address for each possible leaf table. Only
// nonempty leaf tables are installed, counted and reachable via the root.
export const leafBase = (pid: number, rootIndex: number) => (pid * 1024 + rootIndex) * 4096;
export const roots = (table: Map<number, Mapping>) => new Set(Array.from(table.keys(), vpn => Math.floor(vpn / 1024)));
export const tableBytes = (mode: Mode, table: Map<number, Mapping>) =>
  mode === "linear" ? 256 : 4096 * (1 + roots(table).size);

export function validFrame(mode: Mode, pfn: number) {
  if (!Number.isInteger(pfn) || pfn < 0) return false;
  if (mode === "linear") return pfn > 0 && pfn < 64;
  return pfn < 2 ** 22 && !(pfn >= 256 && pfn < 260) && !(pfn >= 1024 && pfn < 5120);
}

export function initialMemory(mode: Mode): Memory {
  const virtual = mode === "linear" ? [0, 1, 2, 5, 6, 63] : [1027, 1028, 1029, 1030, 0x80000, 0xfffff];
  const tables = pids.map(pid => {
    const table = new Map<number, Mapping>();
    virtual.forEach((vpn, i) => {
      const pfn = (mode === "linear" ? 1 : 0x80000) + (pid - 1) * 12 + [2, 7, 1, 9, 4, 6][i];
      const rights = (["RX", "RW", "R", "RW", "RW", "RW"] as const)[i];
      table.set(vpn, { pfn, rights, user: true });
    });
    return table;
  });
  if (mode === "sv32") {
    // Two independent PTEs map different virtual pages to the same code frame.
    tables[0].set(1028, { pfn: 0x80000, rights: "RW", user: true });
    tables[0].set(1, { pfn: 524295, rights: "RX", user: true });
    tables[1].set(512, { pfn: 524295, rights: "RX", user: true });
  }
  return { tables, tlb: [], hits: 0, misses: 0 };
}

export function edit(memory: Memory, mode: Mode, pid: number, vpn: number, mapping: Mapping | null): Memory {
  if (!pids.includes(pid) || !Number.isInteger(vpn) || vpn < 0 || vpn >= (mode === "linear" ? 64 : 2 ** 20))
    throw new RangeError("Invalid process or page.");
  if (mapping && !validFrame(mode, mapping.pfn)) throw new RangeError("Invalid or reserved frame.");
  const tables = memory.tables.slice();
  const table = new Map(tables[pid - 1]);
  if (mapping) table.set(vpn, mapping);
  else table.delete(vpn);
  tables[pid - 1] = table;
  return { ...memory, tables, tlb: memory.tlb.filter(t => t.asid !== pid || t.vpn !== vpn) };
}

// The teaching format and Sv32 share low flag positions. Pre-set A and D
// for mapped pages so the walk never needs an extra flag write.
export function encode(mapping?: Mapping) {
  if (!mapping) return 0;
  const { pfn, rights, user } = mapping;
  return pfn * 1024 + 0xc1 + (user ? 16 : 0) + (rights.includes("X") ? 8 : 0)
    + (rights.includes("W") ? 4 : 0) + (rights.includes("R") ? 2 : 0);
}

export type Stage = "issue" | "split" | "tlb" | "root" | "leaf" | "check" | "fill" | "retry" | "join" | "data" | "fault";
export type Frame = {
  stage: Stage; title: string; detail: string; reads: number;
  memory: Memory; pa: number | null;
};

export function translate(mode: Mode, memory: Memory, query: Query) {
  const { pid, va, access } = query;
  const linear = mode === "linear";
  if (!pids.includes(pid) || !Number.isInteger(va) || va < 0 || va >= 2 ** (linear ? 16 : 32))
    throw new RangeError("Invalid process or virtual address.");
  const size = pageSize(mode);
  const vpn = Math.floor(va / size), offset = va % size;
  const high = Math.floor(vpn / 1024), low = vpn % 1024;
  const ptbr = base(mode, pid);
  const rootAddress = ptbr + high * 4;
  const leaf = linear ? ptbr : leafBase(pid, high);
  const pteAddress = leaf + low * 4;
  const table = memory.tables[pid - 1];
  const hit = !linear && memory.tlb.find(t => t.asid === pid && t.vpn === vpn);
  const mapping = hit || table.get(vpn);
  const frames: Frame[] = [];
  let reads = 0;
  let pa: number | null = null;
  const fmt = (address: number) => hex(address, linear ? 4 : 8);
  function step(stage: Stage, title: string, detail: string) {
    frames.push({ stage, title, detail, reads, memory, pa });
  }
  step("issue", "Select address space", `P${pid} requests a user-mode ${access.toLowerCase()} at ${fmt(va)}. The OS has loaded ${fmt(ptbr)} as its table base.`);
  step("split", "Split the address", `VPN ${vpn}${linear ? "" : " selects directory entry " + high + " and page-table entry " + low}. Keep the low ${linear ? 10 : 12} bits unchanged as byte offset ${offset}.`);
  if (!linear) {
    if (hit) {
      memory = { ...memory, hits: memory.hits + 1, tlb: [hit, ...memory.tlb.filter(t => t !== hit)] };
      step("tlb", "TLB hit", `ASID ${pid} and VPN ${vpn} match. Use the cached frame and permissions. Neither table needs a memory read.`);
    } else {
      memory = { ...memory, misses: memory.misses + 1 };
      step("tlb", "TLB miss", `No row matches ASID ${pid} and VPN ${vpn}. The walker starts at the page directory.`);
      reads++;
      const present = roots(table).has(high);
      step("root", "Read the directory entry", `${fmt(ptbr)} + ${high} × 4 = ${fmt(rootAddress)}. ${present ? "PFN " + leaf / size + " identifies the page of the page table." : "This directory entry is invalid."}`);
      if (!present) step("fault", "Page fault - Missing table", "No page-table page covers this region. The CPU traps to the OS before accessing data.");
    }
  }
  if (!hit && frames.at(-1)?.stage !== "fault") {
    reads++;
    const tableBase = linear ? fmt(leaf) : `(${leaf / size} × 4096)`;
    step("leaf", "Read the page-table entry", `${tableBase} + ${low} × 4 = ${fmt(pteAddress)}. ${mapping ? "The entry points to data frame " + mapping.pfn + "." : "This entry is invalid."}`);
    if (!mapping) step("fault", "Page fault - Unmapped page", "V = 0. No valid mapping exists for this virtual page. The CPU traps to the OS.");
  }
  if (mapping) {
    const allowed = mapping.user && mapping.rights.includes(access === "Execute" ? "X" : access[0]);
    step("check", "Check user permissions", `PFN ${mapping.pfn} - ${mapping.rights} - U = ${Number(mapping.user)}. User ${access.toLowerCase()} access is ${allowed ? "allowed" : "denied"}.`);
    if (!allowed) {
      step("fault", "Page fault - Protection", "The page is mapped, but this operation is forbidden. No data access occurs.");
    } else {
      if (!linear && !hit) {
        // The array tracks recency. A hit changes recency without moving a hardware row.
        const evicted = memory.tlb[tlbSlots.length - 1];
        const slot = evicted?.slot ?? tlbSlots.find(row => !memory.tlb.some(e => e.slot === row))!;
        const entry = { ...mapping, asid: pid, vpn, slot };
        memory = { ...memory, tlb: [entry, ...memory.tlb.slice(0, tlbSlots.length - 1)] };
        step("fill", "Fill the TLB", `Cache ASID ${pid}, VPN ${vpn} → PFN ${mapping.pfn}. ${evicted ? "Evict the least recently used entry, P" + evicted.asid + " VPN " + evicted.vpn + "." : "A free slot is available."}`);
        step("retry", "Retry the instruction", `TLB row ${slot + 1} now matches ASID ${pid} and VPN ${vpn}. The retry needs no more table reads.`);
      }
      pa = mapping.pfn * size + offset;
      step("join", "Form the physical address", `${mapping.pfn} × ${size} + ${offset} = ${fmt(pa)}. Only the page number changes.`);
      const action = access === "Execute" ? "Fetch an instruction" : access === "Write" ? "Write a byte" : "Read a byte";
      step("data", "Access the physical frame", `${action} at ${fmt(pa)}. This access takes ${reads} table read${reads === 1 ? "" : "s"} and one final memory access.`);
    }
  }
  return { mode, query, vpn, high, low, offset, ptbr, rootAddress, leaf, pteAddress, mapping, hit: !!hit, frames };
}
export type Translation = ReturnType<typeof translate>;
