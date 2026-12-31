import { Line } from "../../kit/react/draw";
import { Flowchart } from "../Flowchart";
import { hex } from "../riscv/model";
import {
  instructionLine,
  l1Sets,
  cacheFields,
  physical,
  root,
  type Action,
  type Frame,
  type Trace,
} from "./model";

import { Cache, field, wordRows } from "./Cache";
import { Hardware } from "./Hardware";

export function Diagram({ trace, frame }: { trace: Trace; frame: Frame }) {
  const {
    pc,
    vpn,
    vpn0,
    vpn1,
    offset,
    rootAddress,
    pointer,
    leafAddress,
    leaf,
  } = trace;
  const { action, storage, pa, word } = frame;
  const base = pa === undefined ? undefined : cacheFields(pa, l1Sets).base;
  const words = base === undefined ? [] : instructionLine(base);
  const walking = [
    "miss",
    "rootRequest",
    "rootReply",
    "leafRequest",
    "leafReply",
    "translationFill",
    "fault",
  ].includes(action);
  const readingRoot = action === "rootRequest" || action === "rootReply";
  const readingLeaf = action === "leafRequest" || action === "leafReply";
  const delivering = action === "word" || action === "selectWord";
  const index = (pc >>> 2) & 15;

  function wire(d: string, actions: Action[], control = false) {
    const active = actions.includes(action);
    return (
      <g className={active ? "wire live" : "wire"}>
        <Line d={d} dashed={control} />
      </g>
    );
  }
  return (
    <div
      className="im-canvas"
      tabIndex={0}
      role="region"
      aria-label="Instruction memory circuit"
    >
      <Flowchart
        textAnchor="start"
        viewBox="0 0 1380 788"
        role="img"
        aria-label={frame.title + ". " + frame.detail}
      >
        <defs>
          {["idle", "active"].map((id) => (
            <marker
              key={id}
              id={"im-" + id}
              viewBox="0 0 8 8"
              markerUnits="userSpaceOnUse"
              markerWidth="8"
              markerHeight="8"
              refX="8"
              refY="4"
              orient="auto"
            >
              <path
                d="M0 0L8 4L0 8Z"
                style={{
                  fill: id === "active" ? "#111" : "#aaa",
                  stroke: "none",
                }}
              />
            </marker>
          ))}
        </defs>
        <text className="region" x="24" y="28">
          ADDRESS TRANSLATION - SV32
        </text>
        <text className="region" x="24" y="377">
          INSTRUCTION DELIVERY
        </text>
        <text className="region" x="1148" y="28">
          PHYSICAL MEMORY
        </text>

        {wire("M150 121H170", ["pc"])}
        {wire("M500 121H565", ["pc", "lookup"])}
        <text x="528" y="141" textAnchor="middle">
          VPN
        </text>
        {wire("M527 121V25H930V70", ["miss", "rootRequest", "leafRequest"])}
        <circle className="junction" cx="527" cy="121" r="3.5" />
        <text x="728" y="18" textAnchor="middle">
          VPN[1] / VPN[0]
        </text>
        {wire("M819 99H900", ["miss"], true)}
        <text x="859" y="89" textAnchor="middle">
          Miss
        </text>
        {wire("M900 147H819", ["translationFill"])}
        <text x="859" y="137" textAnchor="middle">
          Fill
        </text>
        {wire("M1052 106H1148", ["rootRequest"])}
        <text x="1100" y="97" textAnchor="middle">
          Address
        </text>
        {wire("M1148 147H1052", ["rootReply"])}
        <text x="1100" y="137" textAnchor="middle">
          PTE
        </text>
        {wire("M1052 173H1080V206H1148", ["leafRequest"])}
        <text x="1114" y="197" textAnchor="middle">
          Address
        </text>
        {wire("M1148 250H1065V195H1052", ["leafReply"])}
        <text x="1106" y="240" textAnchor="middle">
          PTE
        </text>
        {wire("M960 218V253", ["fault"], true)}
        <text
          x="960"
          y="275"
          textAnchor="middle"
          className={action === "fault" ? "fault" : "quiet"}
        >
          Page fault
        </text>
        {wire("M675 188V213H308V242", ["address"])}
        <text x="570" y="204" textAnchor="middle">
          PPN - 22 bits
        </text>
        {wire("M445 166V242", ["address"])}
        <text x="431" y="186" textAnchor="end">
          Offset
        </text>
        {wire("M491 278H503V332H511V358", ["l1Index"])}
        <text x="525" y="340">
          Physical address
        </text>
        {wire("M660 396H758", ["l2Index"])}
        <text x="709" y="386" textAnchor="middle">
          L1 miss
        </text>
        {wire("M1070 396H1148", ["memory"])}
        <text x="1109" y="386" textAnchor="middle">
          L2 miss
        </text>
        {wire("M1148 720H1070", ["fillL2"])}
        {wire("M722 720H660", ["fillL1"])}
        {[691, 1109].map((x) => (
          <text key={x} x={x} y="711" textAnchor="middle">
            512 bits
          </text>
        ))}
        {wire("M612 434V447H265V499", ["selectWord", "word"], true)}
        <text x="251" y="470" textAnchor="end">
          Word [5:2] - {index}
        </text>
        {wordRows.map((n) => (
          <g key={n}>
            {wire(
              "M312 " + (516 + 16 * n) + "H296",
              n === index ? ["selectWord", "word"] : [],
            )}
          </g>
        ))}
        {wire("M234 636H177", ["word"])}
        <text x="205" y="625" textAnchor="middle">
          32
        </text>
        <g className={action === "pc" ? "current" : ""}>
          <Hardware unit="pc" x={24} y={85} />
          <path d="M34 157L41 148L48 157" />
          <text className="name" x="87" y="112" textAnchor="middle">
            PC
          </text>
          <text x="87" y="136" textAnchor="middle">
            {hex(pc)}
          </text>
          <rect className="bit-field" x="170" y="78" width="330" height="88" />
          <text className="name" x="170" y="64">
            Virtual address - 32 bits
          </text>
          <path d="M280 78V166 M390 78V166" />
          {["Root index", "Leaf index", "Page offset"].map((label, i) => (
            <g key={label}>
              {((readingRoot && i === 0) ||
                (readingLeaf && i === 1) ||
                (action === "address" && i === 2)) && (
                <rect
                  className="selected-cell"
                  x={172 + 110 * i}
                  y="80"
                  width="106"
                  height="84"
                />
              )}
              <text x={225 + 110 * i} y="96" textAnchor="middle">
                {label}
              </text>
              <text x={225 + 110 * i} y="115" textAnchor="middle">
                {["VPN[1]", "VPN[0]", ""][i]}
              </text>
              <text
                className="quiet"
                x={225 + 110 * i}
                y="135"
                textAnchor="middle"
              >
                {["[31:22]", "[21:12]", "[11:0]"][i]}
              </text>
              <text
                className="name"
                x={225 + 110 * i}
                y="155"
                textAnchor="middle"
              >
                {field([vpn1, vpn0, offset][i])}
              </text>
            </g>
          ))}
        </g>

        <g
          transform="translate(565 55)"
          className={
            ["lookup", "miss", "translationFill", "address"].includes(action)
              ? "current"
              : ""
          }
        >
          <Hardware unit="tlb" />
          <text className="name" x="12" y="22">
            I-TLB
          </text>
          <text x="242" y="22" textAnchor="end">
            {field(vpn)}
          </text>
          <path d="M0 32H254 M0 60H254 M0 96H254 M115 32V133 M201 32V133" />
          <text x="52" y="51">
            VPN
          </text>
          <text x="137" y="51">
            PPN
          </text>
          <text x="213" y="51">
            V X
          </text>
          {[0, 1].map((n) => {
            const entry = storage.tlb[n];
            return (
              <g key={n} transform={"translate(0 " + n * 36 + ")"}>
                {entry?.vpn === vpn && (
                  <rect
                    className="selected-cell"
                    x="1"
                    y="61"
                    width="113"
                    height="34"
                  />
                )}
                <Hardware unit="tlbComparator" x={20} y={78} />
                <text x="20" y="82" textAnchor="middle">
                  =
                </text>
                <text x="44" y="82">
                  {entry ? field(entry.vpn) : "—"}
                </text>
                <text x="125" y="82">
                  {entry ? field(entry.pte >>> 10) : "—"}
                </text>
                <text x="213" y="82">
                  {entry ? "1 1" : "0 –"}
                </text>
              </g>
            );
          })}
        </g>

        <g className={walking ? "current" : ""}>
          <Hardware unit="walker" x={900} y={70} />
          <text className="name" x="976" y="123" textAnchor="middle">
            Page-table
          </text>
          <text className="name" x="976" y="143" textAnchor="middle">
            walker
          </text>
          <text x="976" y="170" textAnchor="middle">
            {readingRoot
              ? "Level 1"
              : readingLeaf
                ? "Level 0"
                : action === "fault"
                  ? "Trap"
                  : "Sv32"}
          </text>
          <text x="1008" y="42" textAnchor="middle">
            satp.PPN - {field(root >>> 12)}
          </text>
          {wire("M1008 49V70", ["miss", "rootRequest"])}
        </g>
        <g className={action === "address" ? "current" : ""}>
          <rect className="bit-field" x="203" y="242" width="288" height="66" />
          <path d="M395 242V308" />
          <text x="299" y="267" textAnchor="middle">
            PPN [33:12]
          </text>
          <text x="299" y="290" textAnchor="middle">
            {pa === undefined ? "—" : field(Math.floor(pa / 4096))}
          </text>
          <text x="443" y="267" textAnchor="middle">
            [11:0]
          </text>
          <text x="443" y="290" textAnchor="middle">
            {field(offset)}
          </text>
          <text className="name" x="515" y="266">
            Physical address - 34 bits
          </text>
          <text x="515" y="291">
            {pa === undefined ? "Awaiting translation" : physical(pa)}
          </text>
          <text x="780" y="266">
            Line base
          </text>
          <text x="780" y="291">
            {base === undefined ? "—" : physical(base)}
          </text>
        </g>

        <g
          transform="translate(1148 55)"
          className={
            readingRoot ||
            readingLeaf ||
            action === "memory" ||
            action === "fillL2"
              ? "current"
              : ""
          }
        >
          <Hardware unit="memory" />
          <text className="name" x="104" y="24" textAnchor="middle">
            Main memory
          </text>
          <rect
            className={readingRoot ? "selected-cell" : "contents"}
            x="1"
            y="39"
            width="206"
            height="89"
          />
          <rect
            className={readingLeaf ? "selected-cell" : "contents"}
            x="1"
            y="130"
            width="206"
            height="98"
          />
          <path d="M0 38H208 M0 129H208 M0 229H208 M0 325H208 M0 366H208" />
          <text x="15" y="64">
            Root table - level 1
          </text>
          <text x="15" y="87">
            {physical(rootAddress)}
          </text>
          <text x="15" y="110">
            PTE {hex(pointer)}
          </text>
          <text x="15" y="158">
            Leaf table - level 0
          </text>
          <text x="15" y="182">
            {pointer ? physical(leafAddress) : "—"}
          </text>
          <text x="15" y="206">
            PTE {pointer ? hex(leaf) : "—"}
          </text>
          <text x="15" y="266">
            Instruction bytes
          </text>
          <text x="15" y="294">
            {base === undefined ? "—" : physical(base)}
          </text>
          <text x="15" y="354">
            64-byte line
          </text>
          <rect
            className={action === "memory" ? "selected-cell" : "contents"}
            x="1"
            y="367"
            width="206"
            height="341"
          />
          {wordRows.map((n) => (
            <g key={n}>
              <text x="15" y={385 + 21 * n}>
                +{n * 4}
              </text>
              <text x="70" y={385 + 21 * n}>
                {words[n] === undefined ? "—" : hex(words[n])}
              </text>
            </g>
          ))}
        </g>
        <Cache frame={frame} level="l1" />
        <Cache frame={frame} level="l2" />
        <g className={delivering ? "current" : ""}>
          <Hardware unit="wordMux" x={234} y={484} />
          <text
            x="252"
            y="636"
            textAnchor="middle"
            transform="rotate(-90 252 636)"
          >
            16:1 MUX
          </text>
          {wordRows.map((n) => (
            <g key={n}>
              {delivering && n === index && (
                <rect
                  className="selected-cell"
                  x="267"
                  y={508 + 16 * n}
                  width="28"
                  height="16"
                />
              )}
              <text x="290" y={520 + 16 * n} textAnchor="end">
                {n}
              </text>
            </g>
          ))}
        </g>
        <g className={action === "word" ? "current" : ""}>
          <Hardware unit="instructionRegister" x={20} y={586} />
          <path d="M30 686L37 677L44 686" />
          <text className="name" x="99" y="610" textAnchor="middle">
            Instruction
          </text>
          <text className="name" x="99" y="632" textAnchor="middle">
            register
          </text>
          <text x="99" y="661" textAnchor="middle">
            {word === undefined ? "—" : hex(word)}
          </text>
          <text x="99" y="712" textAnchor="middle">
            {frame.assembly ?? "To decode"}
          </text>
        </g>
      </Flowchart>
    </div>
  );
}
