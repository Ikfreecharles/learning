import { Line } from "../../kit/react/draw";
import { blockDepth } from "../datapathArt";
import { Hardware } from "./Hardware";
import { hex } from "../riscv/model";
import {
  cacheFields,
  l1Sets,
  l2Sets,
  l1Ways,
  l2Ways,
  wordsPerLine,
  type Frame,
} from "./model";

export const wordRows = Array.from({ length: wordsPerLine }, (_, n) => n);
export function field(n: number) {
  return "0x" + n.toString(16).toUpperCase();
}

export function Cache({ level, frame }: { level: "l1" | "l2"; frame: Frame }) {
  const first = level === "l1";
  const sets = first ? l1Sets : l2Sets;
  const { pa, action } = frame;
  const address = pa === undefined ? undefined : cacheFields(pa, sets);
  const ways = first ? l1Ways : l2Ways;
  const lines = address
    ? (frame.storage[level].get(address.index)?.lines ?? [])
    : [];
  const checked = frame[level] !== "—";
  const selected = checked
    ? lines.findIndex((item) => item.base === address?.base)
    : -1;
  const line = lines[selected];
  const select = first && (action === "selectWord" || action === "word");
  const indexing = action === (first ? "l1Index" : "l2Index");
  const compare = action === level;
  const filling = action === (first ? "fillL1" : "fillL2");
  const active =
    indexing || compare || select || filling || (!first && action === "fillL1");
  const rows = Array.from({ length: ways }, (_, way) => ({
    way,
    y: first ? 590 + way * 84 : 570 + way * 20,
    tag: lines[way] && cacheFields(lines[way].base, sets).tag,
  }));
  const fields = [
    {
      x: 0,
      w: 110,
      label: "Tag",
      bits: first ? "[33:14]" : "[33:15]",
      value: address && field(address.tag),
      on: compare,
    },
    {
      x: 110,
      w: 106,
      label: "Index",
      bits: first ? "[13:6]" : "[14:6]",
      value: address?.index,
      on: indexing,
    },
    {
      x: 216,
      w: 96,
      label: "Offset",
      bits: "[5:0]",
      value: address?.offset,
      on: select,
    },
  ];
  return (
    <g
      transform={first ? "translate(348 0)" : "translate(758 0)"}
      className={active ? "current" : ""}
    >
      <rect className="bit-field" y="358" width="312" height="76" />
      <path d="M110 358V434 M216 358V434" />
      {fields.map(({ x, w, label, bits, value, on }) => (
        <g key={label}>
          {on && (
            <rect
              className="selected-cell"
              x={x + 2}
              y="360"
              width={w - 4}
              height="72"
            />
          )}
          <text x={x + w / 2} y="379" textAnchor="middle">
            {label}
          </text>
          <text x={x + w / 2} y="401" textAnchor="middle" className="quiet">
            {bits}
          </text>
          <text x={x + w / 2} y="423" textAnchor="middle" className="name">
            {value ?? "—"}
          </text>
        </g>
      ))}
      <g className={indexing ? "wire live" : "wire"}>
        <Line d="M163 434V476" />
      </g>
      <Hardware unit="cache" x={-36} y={476} />
      <text className="name" x="-24" y="497">
        {first ? "L1-I - 32 KiB" : "L2 - 256 KiB"}
      </text>
      <text x="291" y="497" textAnchor="end">
        {sets} sets - {ways}-way
      </text>
      <rect className="contents" x="-35" y="509" width="138" height="254" />
      {wordRows.map((n) => (
        <g key={n}>
          {select && n === address?.word && (
            <rect
              className="selected-cell"
              x="-35"
              y={508 + n * 16}
              width="138"
              height="16"
            />
          )}
          {n > 0 && n % 4 === 0 && <path d={`M-36 ${508 + 16 * n}H104`} />}
          <text x="-32" y={520 + n * 16}>
            {n}
          </text>
          <text x="-9" y={520 + n * 16}>
            {line ? hex(line.words[n]) : "—"}
          </text>
        </g>
      ))}
      <path d="M-36 508H294 M104 508V764 M104 541H294" />
      {indexing && (
        <rect
          className="selected-cell"
          x="105"
          y="509"
          width="188"
          height="31"
        />
      )}
      <text x="111" y="529" className="name">
        Set {address?.index ?? "—"}
      </text>
      <text x="291" y="529" textAnchor="end">
        {line ? "Way " + selected : checked ? "Miss" : "—"}
      </text>
      <Hardware unit="wayMux" x={121} y={544} />
      <text textAnchor="middle">
        {["M", "U", "X"].map((letter, i) => (
          <tspan key={letter} x="130" y={622 + i * 17}>
            {letter}
          </tspan>
        ))}
      </text>
      <g className={line && active ? "wire live" : "wire"}>
        <Line d="M121 635H104" />
      </g>
      <g className={compare ? "tag-bus compare" : "tag-bus"}>
        <path d={`M55 434V461H305V${rows[ways - 1].y}`} />
      </g>
      <text x="161" y="555" textAnchor="middle">
        W
      </text>
      <text x="179" y="555" textAnchor="middle">
        V
      </text>
      <text x="228" y="555" textAnchor="middle">
        Tag
      </text>
      <g className={line && active ? "wire live" : "wire"}>
        <Line d="M296 717V733" dashed />
      </g>
      <rect
        x="294"
        y={rows[0].y + 6}
        width="4"
        height={711 - rows[0].y}
        className="contents"
      />
      {rows.map(({ way, y, tag }) => {
        const chosen = way === selected;
        return (
          <g key={way}>
            <title>{`Way ${way} - ${tag === undefined ? "Invalid" : "Valid - tag " + field(tag)}${chosen ? " - selected" : ""}`}</title>
            <rect
              x="153"
              y={y - 9}
              width="113"
              height="18"
              className={chosen ? "selected-cell" : "contents"}
            />
            <g className={chosen && active ? "wire live" : "wire"}>
              <Line d={`M153 ${y}H139`} />
            </g>
            <g className={chosen ? "name" : ""}>
              <text x="161" y={y + 4} textAnchor="middle">
                {way}
              </text>
              <text x="179" y={y + 4} textAnchor="middle">
                {address ? Number(tag !== undefined) : "—"}
              </text>
              <text x="228" y={y + 4} textAnchor="middle">
                {tag === undefined ? "—" : field(tag)}
              </text>
            </g>
            <g
              className={
                active && selected >= 0 && way >= selected ? "compare" : ""
              }
            >
              <path
                d={`M296 ${y + 6}V${way === ways - 1 ? 717 : rows[way + 1].y + 6}`}
                strokeDasharray="3 2"
              />
            </g>
            <g className={chosen && active ? "compare" : ""}>
              <path d={`M286 ${y + 6}H296`} />
            </g>
            <g className={compare ? "compare" : ""}>
              <path d={`M266 ${y}H273.2 M288.8 ${y}H305`} />
              {way < ways - 1 && (
                <circle className="junction" cx="305" cy={y} r="2" />
              )}
              <g className={chosen ? "chosen" : ""}>
                <Hardware unit="tagComparator" x={281} y={y} />
                <text x="281" y={y + 4} textAnchor="middle">
                  {chosen ? "✓" : "="}
                </text>
              </g>
            </g>
          </g>
        );
      })}
      <Hardware unit="encoder" x={170} y={733} />
      <g className={line && active ? "wire live" : "wire"}>
        <Line d={`M170 745H130V${713.5 + blockDepth}`} dashed />
      </g>
      <text x="237" y="749" textAnchor="middle">
        {line
          ? "Select " + selected.toString(2).padStart(first ? 1 : 3, "0")
          : "Way encoder"}
      </text>
    </g>
  );
}
