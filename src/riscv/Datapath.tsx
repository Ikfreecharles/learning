import type { RefObject } from "react";
import { Line, Solid } from "../../kit/react/draw";
import { netLabel, netUsed, type Scene } from "./geometry";
import { hex, type PartId, type Trace } from "./model";
export function Datapath({
  scene,
  trace: t,
  stage,
  selected,
  onSelect,
  attention,
}: {
  scene: Scene;
  trace: Trace;
  stage: number;
  selected: PartId | null;
  onSelect: (id: PartId) => void;
  attention: RefObject<SVGGElement | null>;
}) {
  const c = t.controls;
  const shortHex = (word: number) =>
    hex(word).replace(/^0x0+(?=[\dA-F])/, "0x");
  const value = (part: PartId): string => {
    switch (part) {
      case "pc":
        return shortHex(t.before.pc);
      case "instruction":
        return stage >= 1 ? hex(t.word) : "Memory";
      case "control":
        return `${t.format}-format`;
      case "registers":
        return "";
      case "immediate":
        return t.immediate === null ? "unused" : String(t.immediate);
      case "alu-control":
        return stage >= 2
          ? scene.narrow
            ? t.aluControl
            : `${t.aluControl} · ${t.aluOperation.toUpperCase()}`
          : "decode";
      case "alu-src":
        return `(${c.aluSrc})`;
      case "alu":
        return stage >= 3 ? shortHex(t.result) : "execute";
      case "memory":
        return c.memRead
          ? stage >= 4
            ? t.readData === null
              ? "fault"
              : hex(t.readData)
            : "read word"
          : c.memWrite
            ? "write at edge"
            : "unused";
      case "writeback":
        return c.memtoReg === null ? "—" : `(${c.memtoReg})`;
      case "plus4":
        return shortHex(t.sequentialPC);
      case "branch-add":
        return t.branchTarget === null ? "unused" : shortHex(t.branchTarget);
      case "branch-and":
        return stage >= 3 ? String(c.pcSrc) : "";
      case "pc-mux":
        return `(${c.pcSrc})`;
    }
  };
  const unused = (id: PartId): boolean =>
    id === "immediate"
      ? t.immediate === null
      : id === "memory"
        ? t.address === null
        : id === "writeback"
          ? !c.regWrite
          : id === "branch-add"
            ? !c.branch
            : false;
  const caption = (id: PartId): string =>
    scene.narrow
      ? ""
      : id === "plus4"
        ? "PC + 4"
        : id === "branch-add"
          ? "PC + offset"
          : id === "registers"
            ? "32 × 32 bits"
            : "";
  const ordered = [...scene.routes].sort(
    (a, b) =>
      Number(netUsed(a, t) && stage >= a.stage) -
      Number(netUsed(b, t) && stage >= b.stage),
  );
  return (
    <svg
      className="rv-datapath"
      data-narrow={scene.narrow ? "" : undefined}
      viewBox={`0 0 ${scene.view.width} ${scene.view.height}`}
      role="img"
      aria-labelledby="rv-art-title rv-art-desc"
      tabIndex={-1}
      focusable="false"
    >
      <title id="rv-art-title">
        RV32I datapath for {t.instruction.operation.toUpperCase()}
      </title>
      <desc id="rv-art-desc">
        Square components, notched ALUs, trapezoid multiplexers and a D-shaped
        AND gate. The complete diagram fits its frame. Arrowheads mark
        destinations; dots mark shared branches. Crossings without a dot are
        separate signals. Black routes are active, dashed routes carry control,
        and very light grey routes are unused for this instruction. MemRead{" "}
        {c.memRead} and MemWrite {c.memWrite} have separate connections. The
        write-back MUX receives memory read data on upper input 0 and the ALU
        result on lower input 1. The board retains pre-edge signals; stored
        post-edge state is shown below.
      </desc>
      <defs>
        <marker
          id="rv-arrow"
          viewBox="0 0 6 6"
          refX="6"
          refY="3"
          markerWidth="5"
          markerHeight="5"
          orient="auto"
        >
          <path d="M0 0 6 3 0 6Z" fill="context-stroke" />
        </marker>
      </defs>
      <g className="rv-board">
        <Solid paths={scene.board} tone="faint" crease="none" />
      </g>
      {ordered.map((net) => (
        <g
          key={net.id}
          className="rv-net"
          data-kind={net.kind}
          data-unused={!netUsed(net, t) ? "" : undefined}
          data-active={stage >= net.stage && netUsed(net, t) ? "" : undefined}
          data-current={
            netUsed(net, t) &&
            (stage === net.stage ||
              (stage === 5 &&
                ["write-data", "next-pc", "store"].includes(net.id)))
              ? ""
              : undefined
          }
        >
          <title>{netLabel(net, t)}</title>
          <Line d={net.d} tone="mid" />
        </g>
      ))}
      {scene.art.map(({ block, paths }) => (
        <g
          key={block.id}
          className="rv-block"
          data-selected={selected === block.id ? "" : undefined}
          data-unused={unused(block.id) ? "" : undefined}
          onClick={() => onSelect(block.id)}
        >
          <Solid paths={paths} tone="mid" crease="lo" />
          <text
            x={block.x}
            y={
              block.y +
              (block.id === "branch-and" || block.id === "registers" ? 4 : -10)
            }
            className="rv-block-name"
          >
            {block.w < 90 && block.id === "alu-control"
              ? "ALU Ctrl"
              : block.label}
          </text>
          <text
            x={block.x}
            y={
              block.y +
              (block.id === "alu"
                ? block.h * 0.22
                : block.id === "branch-and"
                  ? 21
                  : 11)
            }
            className="rv-block-value"
          >
            {value(block.id)}
          </text>
          {caption(block.id) && (
            <text
              x={block.x}
              y={block.y + block.h / 2 + 24}
              className="rv-block-sub"
            >
              {caption(block.id)}
            </text>
          )}
        </g>
      ))}
      <g className="rv-junctions">
        {scene.junctions.map(([x, y]) => (
          <circle
            key={`${x}-${y}`}
            cx={x}
            cy={y}
            r={scene.narrow ? 2.4 : 4.3}
          />
        ))}
      </g>
      <path
        className="rv-constant-wire"
        d={`M${scene.constant.from[0]} ${scene.constant.from[1]}L${scene.constant.to[0]} ${scene.constant.to[1]}`}
      />
      <text
        x={scene.constant.label[0]}
        y={scene.constant.label[1]}
        className="rv-constant"
      >
        4
      </text>
      <g className="rv-wire-labels" display={scene.narrow ? "none" : undefined}>
        {scene.routes
          .filter((net) => net.id !== "fetch" && net.id !== "address")
          .map((net) => (
            <text
              key={net.id}
              x={net.at[0]}
              y={net.at[1]}
              textAnchor={net.id === "regwrite" ? "end" : undefined}
              data-unused={!netUsed(net, t) ? "" : undefined}
            >
              {netLabel(net, t)}
            </text>
          ))}
      </g>
      <g className="rv-port-labels" display={scene.narrow ? "none" : undefined}>
        {scene.ports
          .filter((pin) =>
            [
              "reg-select",
              "reg-rs2",
              "reg-rd",
              "reg-write",
              "mem-address",
              "mem-data",
            ].includes(pin.id),
          )
          .map((pin) => {
            const block = scene.blocks.find((item) => item.id === pin.part)!;
            const destination = pin.id === "reg-rd";
            const text =
              pin.id === "reg-select"
                ? `x${t.instruction.rs1} - read reg`
                : pin.id === "reg-rs2"
                  ? t.format === "I"
                    ? "—"
                    : `x${t.instruction.rs2} - read reg`
                  : destination
                    ? c.regWrite
                      ? `x${t.instruction.rd} - write reg`
                      : "—"
                    : pin.id === "mem-address"
                      ? "Address"
                      : "Write data";
            const inactive =
              pin.id === "reg-rs2"
                ? t.format === "I"
                : destination || pin.id === "reg-write"
                  ? !c.regWrite
                  : pin.id === "mem-data"
                    ? !c.memWrite
                    : pin.id === "mem-address"
                      ? t.address === null
                      : false;
            return (
              <text
                key={pin.id}
                x={block.x - block.w / 2 + 8}
                y={pin.at[1] + (pin.id === "mem-data" ? -4 : 4)}
                data-unused={inactive ? "" : undefined}
              >
                {text}
              </text>
            );
          })}
      </g>
      <g className="rv-mux-port-labels">
        {scene.ports
          .filter((pin) =>
            [
              "src-zero",
              "src-one",
              "wb-zero",
              "wb-one",
              "pm-zero",
              "pm-one",
            ].includes(pin.id),
          )
          .map((pin) => (
            <text
              key={pin.id}
              x={pin.at[0] + 4}
              y={pin.at[1] + (pin.id.endsWith("zero") ? -5 : 14)}
            >
              {pin.id.endsWith("zero") ? "0" : "1"}
            </text>
          ))}
      </g>
      <g ref={attention} className="rv-attention">
        {scene.art
          .filter((item) => item.block.id === selected)
          .map((item) => (
            <path key={item.block.id} d={item.paths.top} />
          ))}
      </g>
    </svg>
  );
}
