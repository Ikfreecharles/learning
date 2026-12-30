import { useEffect, useRef, useState, type ReactNode } from "react";
import { address, type Request } from "./memory";
import { empty, example, rover, statistics, strategies, trace, type Heap, type Segment, type Strategy } from "./freeSpace";
import { usePlayback } from "./Shared";
import "./freeSpace.css";

const descriptions: Record<Strategy, string> = {
  "First fit": "Start at the head. Take the first block large enough for the request.",
  "Best fit": "Check every free block. Choose the smallest one that fits.",
  "Worst fit": "Check every free block. Choose the largest one that fits.",
  "Next fit": "Start at the rover after the last allocation. Wrap to the head if necessary and stop at the first fit.",
  "Buddy allocation": "Round up to a power of two. Split the smallest suitable block in half until it fits. Only free siblings can merge.",
};

const noFocus: number[] = [];
const buddyExample = trace(empty, "Buddy allocation", { op: "malloc", size: 7 });
type DiagramProps = {
  blocks: Segment[];
  focus: number[];
  selected: string;
  select?: (name: string) => void;
};

function BuddyTree({ blocks, focus, selected, select }: DiagramProps) {
  function branch(start: number, size: number): ReactNode {
    const leaf = blocks.find(b => b.start === start && b.size === size);
    const name = leaf?.allocation?.name;
    const active = leaf && focus.includes(start);
    return <li>
      <button className={leaf ? "fs-leaf" : "fs-parent"} data-focus={active || undefined}
        disabled={!name || !select} aria-pressed={name ? name === selected : undefined}
        onClick={() => name && select?.(name)} title={`${address(start)} · ${size} KB`}>
        <b>{size} KB</b>
        <span>{leaf ? name ?? "Free" : "Split"}</span>
        <small>{address(start)}</small>
      </button>
      {!leaf && size > 1 && <ul>{branch(start, size / 2)}{branch(start + size / 2, size / 2)}</ul>}
    </li>;
  }
  return <ul className="fs-tree" aria-label="Buddy allocation tree">{branch(0, 64)}</ul>;
}

function SpaceDiagram({ blocks, focus, selected, select, buddy, cursor, candidate, visited }: DiagramProps & {
  buddy: boolean; cursor?: Segment; candidate?: number; visited: number[];
}) {
  const panel = useRef<HTMLDivElement>(null);
  const free = blocks.filter(b => !b.allocation);
  // Enlarge only tiny rows and use the same positions for their leader lines.
  const heights = blocks.map(b => Math.max(4, b.size));
  const total = heights.reduce((sum, h) => sum + h, 0);
  let offset = 0;
  const rows = blocks.map((block, i) => {
    const top = offset / total * 100;
    offset += heights[i];
    return { block, top, height: heights[i] / total * 100 };
  });
  const minHeight = Math.max(total * 0.6, buddy ? 0 : free.length * 8 + 5);
  useEffect(() => {
    const area = panel.current;
    if (!area) return;
    if (!focus.length) { area.scrollTop = 0; return; }
    const node = area.querySelector<HTMLElement>(".fs-nodes [data-focus]") ?? area.querySelector<HTMLElement>(".fs-map [data-focus]");
    if (!node) return;
    const bounds = area.getBoundingClientRect();
    const item = node.getBoundingClientRect();
    if (item.top < bounds.top || item.bottom > bounds.bottom) {
      area.scrollTop += item.top - bounds.top - (bounds.height - item.height) / 2;
    }
    const tree = area.querySelector<HTMLElement>(".fs-tree-wrap");
    const leaf = tree?.querySelector<HTMLElement>("[data-focus]");
    if (tree && leaf) {
      const viewport = tree.getBoundingClientRect();
      const bounds = leaf.getBoundingClientRect();
      if (bounds.left < viewport.left || bounds.right > viewport.right) tree.scrollLeft += bounds.left - viewport.left - viewport.width / 2;
      if (bounds.top < viewport.top || bounds.bottom > viewport.bottom) tree.scrollTop += bounds.top - viewport.top - viewport.height / 2;
    }
  }, [focus]);
  return <section className="fs-diagram">
    <div className="fs-headings">
      <h2>Address space <small>64 KB{total > 64 && " · Small rows enlarged"}</small></h2>
      <h2>{buddy ? "Buddy tree" : "Linked free list"} <small>{buddy ? "Block size · State · Address" : `${free.length} free block${free.length === 1 ? "" : "s"}`}</small></h2>
    </div>
    <div className="fs-viewport" ref={panel}>
      <div className="fs-drawing" style={{ minHeight: minHeight + "rem" }}>
        <div className="fs-map">
          {rows.map(({ block: b, top, height }) => {
            const name = b.allocation?.name;
            const waste = b.allocation ? b.size - b.allocation.requested : 0;
            return <button key={b.start} style={{ top: top + "%", height: height + "%" }}
              className={name ? "fs-used" : "fs-hole"} disabled={!name || !select}
              aria-pressed={name ? name === selected : undefined}
              data-focus={focus.includes(b.start) || undefined}
              onClick={() => name && select?.(name)}
              title={`${address(b.start)} to ${address(b.start + b.size - 1 / 1024)}${waste ? " · " + waste + " KB internal waste" : ""}`}>
              <small>{address(b.start)}</small>
              <span>{name ?? "Free"} · {b.size} KB</span>
              {waste > 0 && <i style={{ height: waste / b.size * 100 + "%" }} />}
            </button>;
          })}
          <small className="fs-end">0x10000</small>
        </div>
        {buddy ? <div className="fs-tree-wrap"><BuddyTree blocks={blocks} focus={focus} selected={selected} select={select} /></div> : <>
          <svg className="fs-leaders" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {rows.filter(r => !r.block.allocation).map(({ block: b, top, height }, i) => <line key={b.start} x1="0" x2="100" y1={top + height / 2}
              y2={(i + 0.5) / free.length * 100} stroke={focus.includes(b.start) ? "#111" : "#aaa"}
              strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />)}
          </svg>
          <div className="fs-nodes">
            <span className="fs-head">Head</span>
            {free.map((b, i) => {
              const next = free[i + 1];
              return <div key={b.start} className="fs-node" data-focus={focus.includes(b.start) || undefined}
                data-visited={visited.includes(b.start) || undefined}>
                <span><small>Address</small>{address(b.start)}</span>
                <span><small>Size</small>{b.size} KB</span>
                <span><small>Next</small>{next ? address(next.start) : "NULL"}</span>
                {cursor === b && <b className="fs-rover">Rover</b>}
                {candidate === b.start && <b className="fs-choice">Choice</b>}
              </div>;
            })}
            <span className="fs-null">NULL</span>
          </div>
        </>}
      </div>
    </div>
    <div className="fs-legend">
      <span>Free</span><span>Allocated</span><span>Selected</span><span>Current step</span>
      {buddy && <span>Internal waste</span>}
    </div>
  </section>;
}

export default function FreeSpaceStudy() {
  const [strategy, setStrategy] = useState<Strategy>("First fit");
  const [listHeap, setListHeap] = useState(example);
  const [buddyHeap, setBuddyHeap] = useState(buddyExample.at(-1)!.heap);
  const [size, setSize] = useState(7);
  const [selected, select] = useState("p2");
  const [operation, setOperation] = useState<{ request: Request; steps: ReturnType<typeof trace> } | null>(null);
  const buddy = strategy === "Buddy allocation";
  const steps = operation?.steps ?? [];
  const last = Math.max(0, steps.length - 1);
  const { index, seek, controls, start } = usePlayback(last);
  const step = steps[index];
  const final = index === last;
  const heap = step?.heap ?? (buddy ? buddyHeap : listHeap);
  const stats = statistics(heap);
  const live = heap.blocks.filter(b => b.allocation);
  const pointer = live.find(b => b.allocation?.name === selected)?.allocation ?? (final ? live.at(-1)?.allocation : undefined);
  const valid = Number.isInteger(size) && size >= 1 && size <= 64;
  const inspected = steps.slice(0, index + 1).filter(s => s.kind === "Inspect");
  const activeStep = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const el = activeStep.current;
    if (el?.parentElement) el.parentElement.scrollTop = el.offsetTop - el.parentElement.clientHeight / 2 + el.clientHeight / 2;
  }, [index]);
  function reset(next: Heap) {
    if (buddy) setBuddyHeap(next);
    else setListHeap(next);
    select(buddy ? "p1" : "p2");
    setOperation(null);
    seek(0);
  }
  function run(request: Request) {
    const plan = trace(heap, strategy, request);
    const result = plan.at(-1)!;
    if (buddy) setBuddyHeap(result.heap);
    else setListHeap(result.heap);
    if (result.kind === "Allocate") select("p" + heap.serial);
    setOperation({ request, steps: plan });
    start();
  }
  return <div className="fs-study">
    <p className="os-description">Splitting divides a free block to satisfy a request. Coalescing joins neighboring free blocks so a larger request can fit.</p>
    <div className="os-policies" role="group" aria-label="Allocation strategy">
      {strategies.map(s => <button key={s} disabled={!final} aria-pressed={s === strategy}
        onClick={() => {
          setStrategy(s);
          setOperation(null);
          seek(0);
          if ((s === "Buddy allocation") !== buddy) select(buddy ? "p2" : "p1");
        }}>{s}</button>)}
    </div>
    <div className="os-bar">
      <label>Request <input type="number" min="1" max="64" required aria-invalid={!valid}
        value={Number.isNaN(size) ? "" : size} disabled={!final}
        onChange={e => setSize(e.target.valueAsNumber)} /> KB</label>
      <button className="primary" disabled={!valid || !final} onClick={() => run({ op: "malloc", size })}>Allocate</button>
      {!valid && <span role="alert">Use whole KB from 1 to 64.</span>}
      <label>Block <select value={pointer?.name ?? ""} disabled={!final || !pointer} onChange={e => select(e.target.value)}>
        {!pointer && <option value="">{live.length ? "—" : "None"}</option>}
        {live.map(b => <option key={b.start} value={b.allocation!.name}>{b.allocation!.name} · {address(b.start)}</option>)}
      </select></label>
      <button disabled={!pointer || !final} onClick={() => pointer && run({ op: "free", name: pointer.name })}>Free block</button>
      <button className="fs-example" onClick={() => { reset(buddy ? buddyExample.at(-1)!.heap : example); setSize(7); }}>Reset example</button>
      <button onClick={() => reset(empty)}>Empty heap</button>
    </div>
    <div className="fs-layout">
      <SpaceDiagram blocks={heap.blocks} buddy={buddy} cursor={strategy === "Next fit" ? rover(heap) : undefined}
        selected={pointer?.name ?? ""} select={final ? select : undefined}
        candidate={step?.candidate} focus={step?.focus ?? noFocus}
        visited={final ? [] : inspected.flatMap(s => s.focus)} />
      <section className="fs-sidebar">
        <h2>{strategy}</h2>
        <p>{descriptions[strategy]}</p>
        <dl className="fs-stats">
          <div><dt>Allocated</dt><dd>{stats.allocated} KB</dd></div>
          <div><dt>Free</dt><dd>{stats.free} KB</dd></div>
          <div><dt>Largest free</dt><dd>{stats.largest} KB</dd></div>
          <div><dt>Internal</dt><dd>{stats.internal} KB</dd></div>
          <div><dt>External</dt><dd>{Number(stats.external.toFixed(1))}%</dd></div>
          <div><dt>Inspections</dt><dd>{inspected.length}</dd></div>
        </dl>
        {operation && step ? <>
          <div className="os-line">
            <h2>{operation.request.op === "free" ? `free(${operation.request.name})` : `malloc(${operation.request.size * 1024})`}</h2>
            <small>Step {index + 1} / {steps.length}</small>
            <button className="os-link" disabled={final} onClick={() => seek(last)}>Finish →</button>
          </div>
          {controls}
          <div className="os-event" role="status"><b>{step.kind}</b><p>{step.detail}</p></div>
          <div className="fs-log">
            {steps.map((s, i) => <button key={i} ref={i === index ? activeStep : null} aria-current={i === index ? "step" : undefined}
              onClick={() => seek(i)}><span>{i + 1}</span> {s.kind} <small>{s.focus.map(address).join(" + ")}</small></button>)}
          </div>
        </> : <div className="fs-prompt">
          <h2>Try a sequence</h2>
          {buddy ? <p>Start with an empty heap and allocate 7 KB. Follow the splits down to 8 KB, then free the block to rebuild the tree.</p>
            : <p>Reset the example and allocate 7 KB. Change strategy and repeat from the same example to compare the chosen addresses.</p>}
          <p>{buddy ? "Select an allocated leaf to free it." : "To see two merges, reset the example and free p2 between the 8 KB and 16 KB holes."}</p>
        </div>}
      </section>
    </div>
    <div className="os-notes">
      <p><b>Internal fragmentation</b> counts allocated bytes left unused by rounding. Addresses are byte offsets from the heap base. The model uses 1 KB units and omits metadata.</p>
      <p><b>External fragmentation</b> uses 1 − largest free block / total free space, shown as 0% when full.</p>
    </div>
  </div>;
}
