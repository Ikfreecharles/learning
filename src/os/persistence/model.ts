export type Request = {
  name: string;
  delay: number;
  blocks: number;
  transfer: "CPU" | "DMA";
};

export const devices: Request[] = [
  { name: "Hard disk", delay: 22, blocks: 6, transfer: "DMA" },
  { name: "Network adapter", delay: 14, blocks: 4, transfer: "DMA" },
  { name: "SSD", delay: 2, blocks: 5, transfer: "DMA" },
  { name: "Keyboard", delay: 1, blocks: 1, transfer: "CPU" },
];

export const policies = ["Hybrid", "Poll only", "Interrupt only"] as const;
export type Policy = typeof policies[number];
type State = "Queued" | "Polling" | "Waiting" | "IRQ pending" | "Handling" | "Ready" | "Copying" | "DMA" | "DMA IRQ" | "Done";
type Read = Request & {
  id: number;
  state: State;
  readyAt: number;
  polls: number;
  delivered: number;
  detection: "Poll" | "IRQ" | null;
};
type ProcessId = `P${number}` | "BG";
type Action = "Issue" | "Poll" | "IRQ" | "Handle" | "Setup" | "Copy" | "Switch" | "User" | "Finish";
export type Frame = {
  time: number;
  action: Action;
  process: ProcessId;
  switchedFrom: ProcessId | null;
  // The device being serviced can belong to a different process during an IRQ.
  cpu: number | null;
  dma: number | null;
  reads: Read[];
  detail: string;
};

// A tick shows the action during [t, t + 1) and the resulting buffer contents.
// Polling is bounded by the budget, not by foreknowledge of the response time.
export function simulate(requests: Request[], policy: Policy, threshold: number) {
  const limit = policy === "Poll only" ? Infinity : policy === "Interrupt only" ? 0 : threshold;
  const reads: Read[] = requests.map((r, id) => ({
    ...r, id, state: "Queued", readyAt: 0, polls: 0, delivered: 0, detection: null,
  }));
  const frames: Frame[] = [];
  const interrupts: Read[] = [];
  // P1 starts on the CPU. Each reader owns one request. BG is always runnable.
  let process: ProcessId = "P1";
  while (reads.some(r => r.state !== "Done")) {
    const time = frames.length;
    for (const r of reads) {
      if (r.state === "Waiting" && time >= r.readyAt) {
        r.state = "IRQ pending";
        interrupts.push(r);
      }
    }

    // One driver operation at a time. An IRQ stays latched during a poll
    // window, a CPU copy or another handler. DMA runs on a separate channel.
    const dma = reads.find(r => r.state === "DMA");
    const ready = reads.filter(r => r.state === "Ready" && (r.transfer === "CPU" || !dma));
    const cpu = reads.find(r => r.state === "Polling" || r.state === "Copying" || r.state === "Handling")
      ?? interrupts.shift()
      ?? ready.find(r => process === `P${r.id + 1}`)
      ?? ready[0]
      ?? reads.find(r => r.state === "Queued");
    // Interrupt entry and acknowledgement keep the interrupted context installed.
    // Only dispatching another process costs a tick. Devices keep advancing.
    const handler = cpu?.state === "IRQ pending" || cpu?.state === "DMA IRQ" || cpu?.state === "Handling";
    const next: ProcessId = handler ? process : cpu ? `P${cpu.id + 1}` : "BG";
    const switchedFrom: ProcessId | null = next !== process ? process : null;
    let action: Action;
    let detail: string;
    if (switchedFrom) {
      action = "Switch";
      detail = `The OS saves ${switchedFrom}’s registers and restores ${next}’s registers. This takes one CPU tick.`;
      process = next;
    } else if (!cpu) {
      action = "User";
      detail = "The background process runs while the readers wait for I/O.";
    } else if (cpu.state === "Queued") {
      action = "Issue";
      cpu.readyAt = time + cpu.delay;
      cpu.state = limit ? "Polling" : "Waiting";
      detail = `The driver issues a read to the ${cpu.name} and ${limit ? "starts polling" : "enables its interrupt"}.`;
    } else if (cpu.state === "Polling") {
      action = "Poll";
      cpu.polls++;
      if (time >= cpu.readyAt) {
        cpu.detection = "Poll";
        cpu.state = "Ready";
        detail = `Poll ${cpu.polls} finds the ${cpu.name} ready. No device interrupt is needed.`;
      } else if (cpu.polls >= limit) {
        cpu.state = "Waiting";
        detail = `The ${cpu.name} is still busy after ${cpu.polls} ${cpu.polls === 1 ? "check" : "checks"}. The driver enables interrupts and releases the CPU.`;
      } else {
        detail = `Poll ${cpu.polls} reads the ${cpu.name} status register. The device is still busy.`;
      }
    } else if (cpu.state === "IRQ pending" || cpu.state === "DMA IRQ") {
      action = "IRQ";
      const completion = cpu.state === "DMA IRQ";
      if (!completion) cpu.detection = "IRQ";
      cpu.state = "Handling";
      detail = completion
        ? `The DMA controller signals that the ${cpu.name} buffer is full. The CPU enters the interrupt handler.`
        : `The ${cpu.name} signals that data is ready. The CPU enters the interrupt handler.`;
    } else if (cpu.state === "Handling") {
      action = "Handle";
      if (cpu.delivered === cpu.blocks) {
        cpu.state = "Done";
        detail = `The OS acknowledges DMA completion and wakes the task waiting for the ${cpu.name}.`;
      } else {
        cpu.state = "Ready";
        detail = `The OS acknowledges the ${cpu.name} interrupt. The data is ready for ${cpu.transfer === "DMA" ? "a DMA transfer" : "a CPU copy"} to RAM.`;
      }
    } else if (cpu.transfer === "DMA") {
      action = "Setup";
      cpu.state = "DMA";
      detail = `The OS programs the DMA controller to copy ${cpu.blocks} ${cpu.blocks === 1 ? "block" : "blocks"} from the ${cpu.name} data port to RAM buffer B${cpu.id + 1}.`;
    } else {
      action = "Copy";
      cpu.delivered++;
      cpu.state = cpu.delivered === cpu.blocks ? "Done" : "Copying";
      detail = `The CPU reads block ${cpu.delivered} of ${cpu.blocks} from the ${cpu.name} and writes it to B${cpu.id + 1}.`;
      if (cpu.state === "Done") detail += ` ${process}’s read is complete.`;
    }

    if (dma) {
      dma.delivered++;
      detail += ` The DMA controller writes block ${dma.delivered} of ${dma.blocks} to B${dma.id + 1}.`;
      if (dma.delivered === dma.blocks) {
        dma.state = "DMA IRQ";
        interrupts.push(dma);
      }
    }
    frames.push({ time, action, process, switchedFrom, cpu: switchedFrom ? null : cpu?.id ?? null,
      dma: dma?.id ?? null, reads: structuredClone(reads), detail });
  }
  const elapsed = frames.length;
  const polls = frames.filter(f => f.action === "Poll").length;
  const irq = frames.filter(f => f.action === "IRQ" || f.action === "Handle").length;
  const switching = frames.filter(f => f.action === "Switch").length;
  const busy = elapsed - frames.filter(f => f.action === "User").length;
  frames.push({ time: elapsed, action: "Finish", process, switchedFrom: null, cpu: null, dma: null, reads,
    detail: "All reads have finished. The buffers are available to the requesting processes." });
  return { frames, elapsed, polls, irq, switching, busy };
}
