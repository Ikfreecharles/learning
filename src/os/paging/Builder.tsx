import { useState } from "react";
import { defaults, invalid, layout, type Config } from "./tree";

function bytes(n: number) {
  const units = ["B", "KiB", "MiB", "GiB", "TiB", "PiB"];
  let i = 0;
  while (n >= 1024 && n % 1024 === 0 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return n.toLocaleString("en-US") + " " + units[i];
}

const settings: [keyof Config, string][] = [
  ["bits", "Virtual address bits"], ["page", "Page size (bytes)"],
  ["pte", "PTE size (bytes)"], ["physical", "Physical address bits"],
];

export function Builder() {
  const [config, change] = useState(defaults);
  const [levels, setLevels] = useState<number>();
  const error = invalid(config);
  const minimum = error ? null : layout(config);
  const spec = minimum && levels && levels > minimum.minimumLevels && levels <= minimum.vpnBits
    ? layout(config, levels) : minimum;
  return <>
    <div className="os-bar pt-settings">
      {settings.map(([key, name]) => <label key={key}>{name}
        <input type="number" min="1" required value={config[key] || ""} onChange={e => change({...config, [key]: Number(e.target.value)})} />
      </label>)}
      <label>Page-table levels
        <select value={spec?.levels ?? ""} disabled={!spec} onChange={e => setLevels(Number(e.target.value))}>
          {spec && Array.from({length: spec.vpnBits - spec.minimumLevels + 1}, (_, i) =>
            <option key={i} value={spec.minimumLevels + i}>{spec.minimumLevels + i}</option>)}
        </select>
      </label>
      <button type="button" className="os-link" onClick={() => {change(defaults); setLevels(undefined);}}>Reset</button>
    </div>
    {error && <p role="alert">{error}</p>}
    {spec && <section className="pt-section">
      <h2>Page table size</h2>
      <div className="pt-sizes" aria-live="polite">
        {[
          { title: "Worst case", description: `All ${spec.pages.toLocaleString("en-US")} virtual pages mapped`,
            levels: spec.indices, count: spec.tablePages, size: spec.allocatedBytes },
          { title: "Best case", description: "One virtual page mapped",
            levels: spec.indices.map(() => ({ tables: 1, allocatedBytes: spec.page })),
            count: spec.levels, size: spec.minimumMappedBytes },
        ].map(({title, description, levels, count, size}) =>
          <section key={title}>
            <h3>{title}</h3>
            <p>{description}</p>
            <dl>
              {levels.map(({tables, allocatedBytes}, i) => <div key={i}>
                <dt>Level {i + 1}</dt>
                <dd>{tables.toLocaleString("en-US")} × {bytes(spec.page)} = {bytes(allocatedBytes)}</dd>
              </div>)}
              <div className="pt-total">
                <dt>Total</dt>
                <dd>{count.toLocaleString("en-US")} × {bytes(spec.page)} = <strong>{bytes(size)}</strong></dd>
              </div>
            </dl>
          </section>
        )}
      </div>
      <div className="pt-math">
        <dl>
          <div><dt>Virtual pages</dt><dd>{bytes(2 ** spec.bits)} ÷ {bytes(spec.page)} = {spec.pages.toLocaleString("en-US")}</dd></div>
          <div><dt>Linear table size</dt><dd>{spec.pages.toLocaleString("en-US")} × {bytes(spec.pte)} = {bytes(spec.linear)}</dd></div>
          <div><dt>Entries per table page</dt><dd>{bytes(spec.page)} ÷ {bytes(spec.pte)} = {spec.fanout.toLocaleString("en-US")}</dd></div>
          <div><dt>Maximum leaf tables</dt><dd>{spec.pages.toLocaleString("en-US")} ÷ {spec.leafEntries.toLocaleString("en-US")} = {spec.chunks.toLocaleString("en-US")}</dd></div>
        </dl>
        <dl>
          <div><dt>Page offset</dt><dd>log₂({spec.page.toLocaleString("en-US")}) = {spec.offset} bits</dd></div>
          <div><dt>Virtual page number</dt><dd>{spec.bits} − {spec.offset} = {spec.vpnBits} bits</dd></div>
          <div><dt>Physical frame number</dt><dd>{spec.physical} − {spec.offset} = {spec.physical - spec.offset} bits</dd></div>
          <div><dt>Maximum index width</dt><dd>log₂({spec.fanout.toLocaleString("en-US")}) = {spec.indexBits} bits</dd></div>
          <div><dt>Minimum levels</dt><dd>⌈{spec.vpnBits} ÷ {spec.indexBits}⌉ = {spec.minimumLevels}</dd></div>
        </dl>
      </div>
      <h3>Virtual address - {spec.indices.map(t => t.width).join(" + ")} + {spec.offset} = {spec.bits} bits</h3>
      <div className="pt-split">
        {spec.indices.map(({width, shift}, i) => <div key={i} style={{flexGrow:width}}>
          <b>L{i+1} - {width} {width === 1 ? "bit" : "bits"}</b>
          <span>[{shift + spec.offset + width - 1}:{shift + spec.offset}]</span>
          <small>2<sup>{width}</sup> = {(2 ** width).toLocaleString("en-US")} entries</small>
        </div>)}
        <div style={{flexGrow:spec.offset}}><b>Offset - {spec.offset} bits</b><span>[{spec.offset - 1}:0]</span>
          <small>2<sup>{spec.offset}</sup> = {bytes(spec.page)}</small>
        </div>
      </div>
    </section>}
  </>;
}
