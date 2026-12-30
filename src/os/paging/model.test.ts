import test from "node:test";
import assert from "node:assert/strict";
import { edit, encode, initialMemory, pids, tableBytes, translate, validFrame, type Query } from "./model.ts";
import { defaults, invalid, layout, tree } from "./tree.ts";

const read: Query = {pid: 1, va: 0x403034, access: "Read"};

test("linear tables fit side by side in frame zero and isolate the same VA", () => {
  const memory = initialMemory("linear");
  const results = pids.map(pid => {
    const trace = translate("linear", memory, {...read, pid, va: 0x1434});
    assert.equal(trace.pteAddress, (pid - 1) * 256 + 5 * 4);
    assert.deepEqual(trace.frames.map(f => f.stage), ["issue", "split", "leaf", "check", "join", "data"]);
    const done = trace.frames.at(-1)!;
    assert.equal(done.reads, 1);
    assert.equal(done.pa! % 1024, 52);
    return done.pa;
  });
  assert.equal(results[0], 0x2834);
  assert.equal(new Set(results).size, 4);
  assert.equal(tableBytes("linear", new Map()), 256);
  assert.equal(translate("linear", memory, {...read, va: 65535}).pteAddress, 252);
  assert.throws(() => translate("linear", memory, {...read, va: 65536}), RangeError);
});

test("directory PFNs locate distinct page-table pages before the selected PTE supplies a data PFN", () => {
  const memory = initialMemory("sv32");
  for (const [directory, slot, tablePFN, dataPFN] of [[1,3,1025,524290], [512,0,1536,524292], [1023,1023,2047,524294]]) {
    const va = (directory * 1024 + slot) * 4096 + 52;
    const trace = translate("sv32", memory, {...read, va});
    assert.equal(trace.rootAddress, trace.ptbr + directory * 4);
    assert.equal(trace.pteAddress, tablePFN * 4096 + slot * 4);
    assert.equal(trace.frames.at(-1)?.pa, dataPFN * 4096 + 52);
    assert.deepEqual(trace.frames.slice(2).map(f => f.stage), ["tlb", "root", "leaf", "check", "fill", "retry", "join", "data"]);
    const retry = trace.frames.find(f => f.stage === "retry")!;
    assert.equal(retry.reads, 2);
    assert.equal(retry.memory.tlb[0].pfn, dataPFN);
    assert.equal(retry.memory.hits, 0);
    assert.equal(retry.memory.misses, 1);
  }
});

test("Sv32 fills once, then skips the walk only for a matching process", () => {
  const first = translate("sv32", initialMemory("sv32"), read);
  assert.deepEqual([first.high, first.low, first.offset], [1, 3, 52]);
  assert.equal(first.rootAddress, 0x100004);
  assert.equal(first.pteAddress, 0x40100c);
  assert.equal(first.frames[0].memory.tlb.length, 0);
  const end = first.frames.at(-1)!;
  assert.equal(end.pa, 0x80002034);
  assert.equal(end.reads, 2);
  assert.equal(end.memory.misses, 1);
  const again = translate("sv32", end.memory, {...read, va: read.va + 1});
  assert.equal(again.frames.some(f => f.stage === "retry"), false);
  assert.equal(again.frames.at(-1)!.reads, 0);
  assert.equal(again.frames.at(-1)!.pa, 0x80002035);
  assert.equal(again.frames.at(-1)!.memory.hits, 1);
  assert.equal(translate("sv32", end.memory, {...read, pid:2}).hit, false);
  assert.equal(end.memory.hits, 0);
});

test("absent root and absent leaf stop the walk at the right level", () => {
  for (const [va, reads] of [[0x803034, 1], [0x402034, 2]]) {
    const f = translate("sv32", initialMemory("sv32"), {...read, va}).frames.at(-1)!;
    assert.equal(f.stage, "fault");
    assert.equal(f.reads, reads);
    assert.equal(f.pa, null);
    assert.equal(f.memory.tlb.length, 0);
  }
  assert.equal(translate("linear", initialMemory("linear"), {...read,va:0x2834}).frames.at(-1)!.stage, "fault");
});

test("permission checks still apply to hits and mapping edits invalidate only the matching entry", () => {
  let memory = initialMemory("sv32");
  for (const pid of [1,2]) memory = translate("sv32", memory, {...read,pid}).frames.at(-1)!.memory;
  const denied = translate("sv32", memory, {...read, access:"Write"}).frames.at(-1)!;
  assert.equal(denied.stage, "fault");
  assert.equal(denied.pa, null);
  assert.equal(denied.reads, 0);
  const changed = edit(memory, "sv32", 1, 1027, {pfn:5, rights:"RW", user:false});
  assert.deepEqual(changed.tlb.map(e => e.asid), [2]);
  assert.equal(translate("sv32", changed, read).frames.at(-1)!.stage, "fault");
  assert.equal(translate("sv32", memory, {...read,access:"Execute"}).frames.at(-1)!.stage, "data");
});

test("a fifth fill evicts the least recently used ASID and VPN", () => {
  let m = initialMemory("sv32");
  for (const vpn of [1027,1028,1029,1030,1027,0x80000]) {
    m = translate("sv32", m, {...read, va:vpn*4096}).frames.at(-1)!.memory;
  }
  assert.deepEqual(m.tlb.map(e => e.vpn), [0x80000,1027,1030,1029]);
  assert.deepEqual(m.tlb.map(e => e.slot), [1,0,3,2]);
});

test("the TLB matches ASID and VPN in place and reuses an invalidated slot", () => {
  let memory = initialMemory("sv32");
  for (const pid of pids) {
    const miss = translate("sv32", memory, {...read, pid});
    assert.equal(miss.hit, false);
    memory = miss.frames.at(-1)!.memory;
    assert.equal(memory.tlb[0].slot, pid - 1);
  }
  const hit = translate("sv32", memory, {...read, pid: 3, va: read.va + 12});
  assert.equal(hit.hit, true);
  assert.equal(hit.frames.at(-1)!.reads, 0);
  assert.equal(hit.frames.at(-1)!.memory.tlb[0].slot, 2);
  const changed = edit(memory, "sv32", 2, hit.vpn, {pfn: 9, rights: "RX", user: true});
  const refill = translate("sv32", changed, {...read, pid: 2});
  assert.equal(refill.frames.at(-1)!.reads, 2);
  assert.deepEqual(refill.frames.at(-1)!.memory.tlb.map(e => [e.asid, e.slot]), [[2,1],[4,3],[3,2],[1,0]]);
});

test("leaf storage tracks occupied regions and 34-bit destinations stay unsigned", () => {
  const m = initialMemory("sv32");
  const last = { pfn: 2**22 - 1, rights:"RWX", user:true } as const;
  const top = edit(m, "sv32", 1, 0xfffff, last);
  assert.equal(encode(last), 0xfffffcdf);
  assert.equal(translate("sv32", top, {...read, va:0xffffffff}).frames.at(-1)!.pa, 2**34-1);
  const less = edit(top, "sv32", 1, 0xfffff, null);
  assert.equal(tableBytes("sv32", less.tables[0]), 4*4096);
  assert.equal(tableBytes("sv32", top.tables[0]), 5*4096);
  for (const pfn of [-1, 256, 259, 1024, 5119, 2**22]) assert.equal(validFrame("sv32", pfn), false);
  assert.equal(validFrame("linear", 0), false);
});

test("custom construction shares table prefixes, releases the last leaf and translates offsets", () => {
  const spec = layout(defaults);
  const pages = new Map<number, number>();
  assert.equal(spec.linear, 4194304);
  assert.equal(tree(spec, pages, read.va).missing, 1);
  pages.set(1027, 42);
  assert.equal(tree(spec, pages, read.va).pa, 0x2a034);
  assert.equal(tree(spec, pages, read.va+4096).missing, 0);
  pages.set(1028, 43);
  assert.equal(tree(spec, pages, read.va).count, 2);
  pages.set(2048, 44);
  assert.equal(tree(spec, pages, read.va).count, 3);
  pages.delete(2048);
  assert.equal(tree(spec, pages, read.va).count, 2);
});

test("full mapping allocates one page per table, including the root and partial tables", () => {
  const two = layout(defaults);
  assert.deepEqual(two.indices.map(i => i.allocatedBytes), [4096, 4194304]);
  assert.equal(two.allocatedBytes, 4100 * 1024);
  const three = layout(defaults, 3);
  assert.deepEqual(three.indices.map(i => i.tables), [1, 64, 8192]);
  assert.equal(three.tablePages, 8257);
  assert.equal(three.allocatedBytes, 8257 * 4096);
  const small = layout({bits: 16, physical: 16, page: 1024, pte: 4});
  assert.equal(small.allocatedBytes, 1024);
  assert.equal(small.linear, 256);
});

test("the smallest nonempty mapping requires one table page at every level", () => {
  assert.equal(layout(defaults).minimumMappedBytes, 8192);
  assert.equal(layout(defaults, 3).minimumMappedBytes, 12288);
  const config = {bits: 16, physical: 16, page: 1024, pte: 4};
  for (let depth = 1; depth <= 6; depth++) {
    const spec = layout(config, depth);
    const single = tree(spec, new Map([[63, 2]]), 0xffff);
    assert.equal(spec.minimumMappedBytes, single.count * spec.page);
    assert.ok(spec.minimumMappedBytes <= spec.allocatedBytes);
  }
});

test("the selected depth partitions the VPN and determines the usable entries per leaf", () => {
  const three = layout(defaults, 3);
  assert.deepEqual(three.indices.map(i => [i.width, i.shift]), [[6, 14], [7, 7], [7, 0]]);
  assert.equal(three.leafEntries, 128);
  assert.equal(three.chunks, 8192);
  assert.equal(three.minimumLevels, 2);
  assert.deepEqual(layout(defaults, 4).indices.map(i => i.width), [5, 5, 5, 5]);
  for (const config of [defaults, {...defaults, pte: 8}, {bits: 16, physical: 16, page: 1024, pte: 4}]) {
    const min = layout(config);
    for (let depth = min.minimumLevels; depth <= min.vpnBits; depth++) {
      const spec = layout(config, depth);
      assert.equal(spec.indices.length, depth);
      assert.ok(spec.indices.every(i => i.width >= 1 && 2 ** i.width <= spec.fanout));
      assert.equal(spec.indices.reduce((sum, i) => sum + i.width, spec.offset), spec.bits);
      assert.equal(spec.chunks * spec.leafEntries, spec.pages);
    }
    for (const depth of [min.minimumLevels - 1, min.vpnBits + 1, 2.5])
      assert.throws(() => layout(config, depth), RangeError);
  }
});

test("custom widths handle partial roots, deeper trees, single-level tables and invalid formats", () => {
  const wide = layout({...defaults, pte:8});
  assert.deepEqual(wide.indices.map(t => t.width), [2,9,9]);
  assert.equal(wide.linear, 8*1024*1024);
  const path = tree(wide, new Map(), 0xffffffff).path;
  assert.deepEqual(path.map(t => t.index), [3,511,511]);
  const small = layout({bits:16, page:1024, physical:16, pte:4});
  assert.equal(small.levels, 1);
  assert.equal(small.linear, 256);
  assert.equal(tree(small, new Map(), 0xffff).missing, 0);
  assert.deepEqual(layout({bits:48, page:4096, physical:52, pte:8}).indices.map(t => t.width), [9,9,9,9]);
  for (const bad of [{page: 3000}, {pte:3}, {pte:4096}, {physical:12}, {bits:55}, {pte:2}]) {
    assert.ok(invalid({...defaults,...bad}));
  }
});

test("switching linear contexts preserves the byte offset and isolates faults, permissions and edits", () => {
  const before = initialMemory("linear");
  const shared = edit(before, "linear", 2, 5, {pfn:10, rights:"R", user:true});
  const memory = edit(shared, "linear", 3, 5, null);
  const write: Query = {pid:1, va:0x1434, access:"Write"};
  const traces = [1,2,3,4,1].map(pid => translate("linear", memory, {...write, pid}));
  assert.deepEqual(traces.map(t => t.ptbr), [0,256,512,768,0]);
  assert.deepEqual(traces.map(t => t.offset), [52,52,52,52,52]);
  assert.deepEqual(traces.map(t => t.frames.at(-1)?.pa), [0x2834,null,null,0xb834,0x2834]);
  assert.match(traces[1].frames.at(-1)!.title, /Protection/);
  assert.match(traces[2].frames.at(-1)!.title, /Unmapped/);
  assert.equal(translate("linear", memory, {...write, pid:2, access:"Read"}).frames.at(-1)?.pa, 0x2834);
  assert.equal(before.tables[1].get(5)?.pfn, 22);
});

test("different VPNs in P1 and P2 reach one physical frame through independent entries", () => {
  const memory = initialMemory("sv32");
  const p1 = translate("sv32", memory, {...read, va: 0x1034});
  const p2 = translate("sv32", p1.frames.at(-1)!.memory, {...read, pid: 2, va: 0x200034});
  assert.notEqual(p1.pteAddress, p2.pteAddress);
  assert.equal(p2.hit, false);
  for (const trace of [p1, p2]) {
    assert.equal(trace.mapping?.pfn, 524295);
    assert.equal(trace.frames.at(-1)!.pa, 524295 * 4096 + 52);
  }
  const cached = p2.frames.at(-1)!.memory;
  assert.deepEqual(cached.tlb.map(e => [e.asid, e.vpn, e.pfn]), [[2,512,524295], [1,1,524295]]);
  const write = translate("sv32", cached, {...p1.query, access: "Write"}).frames.at(-1)!;
  assert.equal(write.stage, "fault");
  assert.equal(write.memory.tables, memory.tables);
  const changed = edit(cached, "sv32", 1, 1, null);
  assert.equal(translate("sv32", changed, p2.query).hit, true);
  assert.equal(translate("sv32", changed, p1.query).frames.at(-1)!.stage, "fault");
});
