# RV32I datapath explorer

Study 01 (`/#riscv`) supports AND, OR, ADD, SUB, LW, SW, BEQ and ADDI. Its six positions are explanatory propagation checkpoints within one logical cycle, not a pipeline, six clock cycles or measured gate delays. Playback is deliberately slow. Values and bit patterns change discretely; only attention opacity animates. Replay and backward stepping reconstruct the same before-state. A changed PC does not fetch a second instruction.

## Formats and arithmetic

The four R operations use opcode 0110011, rd [11:7], funct3 [14:12], rs1 [19:15], rs2 [24:20] and funct7 [31:25]. Function fields go directly to ALU Control, independently of Imm Gen. LW (opcode 0000011) and ADDI (0010011) use I-format: immediate [31:20], rs1, funct3, rd and opcode. SW (0100011) splits its immediate across [31:25] and [11:7], with no rd. BEQ (1100011) uses B-format: instruction [31] supplies imm[12], [7] supplies imm[11], [30:25] supplies imm[10:5], [11:8] supplies imm[4:1], and imm[0] is zero.

I/S immediates are signed 12-bit values (−2048 through 2047). B immediates are signed byte offsets (−4096 through 4094, even). Imm Gen sign-extends the decoded value to the 32-bit word width. The branch target adds that offset once; there is no extra left shift. Immediate bits in an I/S word are not decoded as an R-type funct7. R-type has no immediate; its immediate paths remain unused.

The register file has 32 32-bit words, two read ports and one edge-triggered write port. Both sources use old values even when rd aliases a source. x0 always reads zero and discards writes. AND/OR are bitwise; ADD/SUB/ADDI retain the low 32 bits and do not arithmetic-overflow trap. Addresses wrap to the 32-bit width. Zero is a combinational test of the execution ALU result, not an ISA condition-code register.

## Control and write-back

The control encodings below describe the chosen circuit; RISC-V does not mandate these particular internal wires. MUX input 0 is the upper/first input, and 1 is the lower/second input. **Write-back input 0 is memory read data, input 1 is the ALU result.** A dash is a don't-care while register write is disabled.

| Instruction | RegWrite | ALUSrc | ALUOp | MemRead | MemWrite | MemtoReg | Branch |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AND/OR/ADD/SUB | 1 | 0 | 10 | 0 | 0 | 1 | 0 |
| LW | 1 | 1 | 00 | 1 | 0 | 0 | 0 |
| SW | 0 | 1 | 00 | 0 | 1 | — | 0 |
| BEQ | 0 | 0 | 01 | 0 | 0 | — | 1 |
| ADDI | 1 | 1 | 00 | 0 | 0 | 1 | 0 |

The 2-bit **ALUOp** input is separate from the 4-bit **ALUControl** output to the execution ALU. The implementation adopts the conventional teaching-ALU encoding below; RISC-V does not require this internal representation. The main request is decoded before R-type function bits, so an immediate with bit 30 set still requests ADD.

| ALU action | ALUControl output |
| --- | --- |
| AND | 0000 |
| OR | 0001 |
| ADD (also LW/SW/ADDI) | 0010 |
| SUB (also BEQ) | 0110 |

The output code and operation appear beside the ALU Control → ALU wire and in the control panel. The decoded block shows both on desktop; narrow views show its four-bit code, with the operation explained in the panel. In the related full teaching ALU, signed set-less-than uses 0111: the lower two selector bits are 11 and the additional subtraction/inversion control is enabled. SLT remains outside the user's eight-operation subset. See the [NUS ALU Control notes](https://www.comp.nus.edu.sg/~adi-yoga/CS2100/notes/ch08c2.html) for the selector versus full-control table; those notes use a MIPS datapath, so their instruction encodings are not applied to this RISC-V model.

ALUOp 10 decodes R-type function fields, 00 selects ADD for address generation/ADDI, and 01 selects SUB for BEQ. ALUSrc 0 selects the second register word; 1 selects the immediate. SW's separate data wire always carries rs2, not the immediate. MemRead and MemWrite have independent control-unit outputs and data-memory inputs; both are driven signals even when their value is 0. Each wire label shows its current 0/1 value, matching the control table. Separate register-selection paths carry rs1, rs2 where present, and rd when register write is enabled. Component labels show the selected register numbers; I-format has no rs2 field and SW/BEQ have no rd field. Branch AND Zero produces PCSrc: 0 selects ALUi's PC+4, 1 selects ALUo's PC+offset. Only BEQ enables this path. An arithmetic zero cannot trigger a branch.

LW reads one 32-bit word at rs1+offset and presents it to write-back input 0. SW writes the old rs2 word at rs1+offset at the edge. BEQ writes no register or memory. At the final edge, PC and any enabled register/memory write commit together; before that the UI shows pending routes and unchanged stored state. The board retains pre-edge signal values for inspection while the state panels display the endpoint separately.

## Memory and exceptions

The UI maps eight editable word cells at 0x2000 through 0x201C; default x8 is 0x2000 and the word at 0x2004 is 42. The model represents word values directly, so no byte-order effect is claimed. The teaching execution environment requires four-byte-aligned, mapped accesses and stops on invalid accesses. Misaligned memory behavior is an execution-environment choice in RISC-V; this is the selected policy here. A load into x0 still performs access checks. A taken BEQ to an address not aligned to four bytes generates an instruction-address-misaligned stop; a not-taken BEQ does not check the target alignment. No partial register/memory/PC update is committed on a stop. Trap-handler CSR effects are not simulated.

Instruction memory is a logical interface returning the selected instruction at PC, initially 0x1000. Actual cache topology, misses and access timing depend on the implementation and are not simulated. Other instructions, jumps, interrupts, trap handling and privilege state are outside this subset.

## Drawing and typography

The unchanged reviewed Anatomy library generates shallow solids: square faces for ordinary components, the same conventional notched silhouette for all three ALUs, trapezoids for MUXes, and a D-shaped branch AND gate with two inputs on its straight edge and one output on its curved edge. Component placement and control/data lanes avoid routing through unrelated component interiors. Each connector has an arrowhead at its destination and a plain tail at its source. Component contact dots are removed; black dots are derived only at true shared-source branches in both layouts. Bus taps into the register file/Imm Gen, the immediate operand tap and the PC fan-out are explicit junctions. Corners and crossings between unrelated nets do not create electrical connections. Crossing masks and text halos are removed so wires remain continuous through crossings. Only a junction dot denotes a connection there. Zero leaves the execution ALU’s right edge above its result output and reaches the lower branch-AND input. Its label sits beside that ALU output. Address and Write data label the memory/register inputs, and the store-data wire names the actual rs2 register. The PC+4 route and both execution-ALU operands connect without intermediate bends. The ALU-result lane is below store data with at least 10px of centreline separation in tested desktop layouts. These are schematic connections, not a physical chip layout. All application colours are neutral greys; unused routes are very light grey. Every study shares the `Page` component mounted outside the route selection in `App.tsx`. Shared CSS supplies the #fff page, 1800px maximum width, 28px gutters (16px on phones) and 10px header padding. The datapath uses the complete available frame without a separate drawing-width cap. Above 1120px, extra width expands only empty horizontal routing columns; symbol dimensions and diagram height remain fixed. Component bodies and empty routing bands are compacted independently so ordinary faces remain square. The complete SVG fits its frame without horizontal panning. Below 900px available drawing width, the same 14 components and 32 nets reflow into three columns; a Manhattan grid routes between the actual ports while avoiding unrelated component bounds. It penalizes crossings and prevents different source nets from sharing wire edges. Narrow views omit wire labels and secondary captions; the control and inspection panels retain those explanations. Text is at least 13px, without scaling it down to fit. The single-style heading spans the page above the full-width instruction builder. Instruction selectors, source values and any immediate share one responsive grid row on wide screens. Bit-field names and ranges share one line, with bits below. Checkpoints, adjacent Back/Next controls and the four value readouts are grouped at the left; explanations sit below their subheadings. Wide register views show 12 cells per row. The eight memory cards share one row above 1080px, with compact gaps/padding at laptop widths up to 1320px; they wrap to four columns at 1080px and two at 800px. Font sizes remain unchanged. The user requested removal of the propagation slider, repeated input/field notes, diagram caption, playback hint and About accordion. The complete model scope and references remain in this document. Georgia is the sole heading family, former mono roles use Arial, and body/buttons are 13px. The library's original sources remain unchanged; application CSS overrides its colour/font tokens.

## Verification and references

Tests check the independent memory-control endpoints/0–1 values and selected register labels across all eight operations, official instruction words, positive/negative boundary immediates, removed opcode/function rejection, independent BigInt arithmetic, signed offset address generation, load/store effects, branch outcomes, alias/x0 behavior, wraparound, precise stop behavior, replay immutability and symbol/port topology. Geometry tests check straight routes, shared-bus taps versus independent crossings, lane clearance, and every route against unrelated component bounds at frame widths from 280px to 1744px.

- [RISC-V RV32I specification: state, formats, arithmetic, branches and memory](https://docs.riscv.org/reference/isa/v20260120/unpriv/rv32.html)
- [RISC-V machine-readable base instruction encodings](https://github.com/riscv/riscv-opcodes/blob/master/extensions/rv_i)
