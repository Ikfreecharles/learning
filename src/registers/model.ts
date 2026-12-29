export type Ports = {
  r1: number;
  r2: number;
  wr: number;
  regWrite: boolean;
  data: number | null;
};

export const initialWords: number[] = Array.from({ length: 32 }, (_, i) =>
  i === 6 ? 12 : i === 7 ? 7 : i === 8 ? 0x2000 : 0,
);

export function readFile(words: readonly number[], ports: Ports) {
  const { r1, r2, wr, regWrite } = ports;
  const decoded = words.map((_, i) => i === wr);
  const enable = decoded.map((selected, i) => i !== 0 && selected && regWrite);

  // Keep the selected rows visible even when both read ports select the same word.
  const visible = new Set([0, r1, r2, wr, 31]);
  for (let i = 1; visible.size < 5; i++) visible.add(i);

  return {
    ...ports, words, decoded, enable,
    rows: [...visible].sort((a, b) => a - b),
    read1: words[r1],
    read2: words[r2],
  };
}

export type Signals = ReturnType<typeof readFile>;

export function risingEdge({ words, enable, data }: Signals) {
  return words.map((word, i) => enable[i] && data !== null ? data >>> 0 : word);
}
