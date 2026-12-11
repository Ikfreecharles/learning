# Learning

## 01 · Single-cycle RISC-V datapath

Build an instruction and follow its data and control signals through the processor. Select a component to inspect it, edit a register or memory word, then step to the clock edge to see what changes.

## 02 · Pipeline timing

Choose **02 Pipeline** or open `/#pipeline` to follow five instructions across nine clock cycles. Select a clock column to see concurrent work, a hardware block to inspect one stage, or a pipeline register to follow its data into the next cycle. Play the sequence or step through it manually.

## Run locally

Use Node.js 24 or later. Run `npm ci`, then `npm run dev` and open the local address printed by Vite. Run `npm test` for the instruction, state and geometry checks. Use `npm run build` to type-check and create the production bundle.

The [model notes](docs/riscv-datapath.md) cover the supported instructions, control signals and memory assumptions. The drawing primitives come from [Anatomy](https://github.com/wheresryan22/anatomy) and are distributed under the [included MIT license](kit/LICENSE).
