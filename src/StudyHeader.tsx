export function StudyHeader({
  current,
}: {
  current: "riscv" | "pipeline" | "pipelined" | "fetch" | "floating" | "alu" | "alu32" | "registers" | "virtualization" | "memory" | "concurrency" | "persistence";
}) {
  return (
    <header className="site-header">
      <a className="wordmark" href={`#${current}`} aria-label="Anatomy">
        <svg viewBox="0 0 28 30" aria-hidden="true">
          <path d="m3 8 11-5 11 5-11 5ZM3 14l11 5 11-5M3 20l11 5 11-5" />
        </svg>
        ANATOMY
      </a>
      <span className="header-divider" aria-hidden="true" />
      <span className="header-tagline">A closer look at ordinary things.</span>
      <nav className="study-switch" aria-label="Object studies">
        <a
          href="#riscv"
          aria-current={current === "riscv" ? "page" : undefined}
        >
          <span>01</span> RISC-V
        </a>
        <a
          href="#pipeline"
          aria-current={current === "pipeline" ? "page" : undefined}
        >
          <span>02</span> Pipeline
        </a>
        <a
          href="#pipelined"
          aria-current={current === "pipelined" ? "page" : undefined}
        >
          <span>03</span> Pipelined datapath
        </a>
        <a href="#fetch" aria-current={current === "fetch" ? "page" : undefined}>
          <span>04</span> Instruction memory
        </a>
        <a href="#floating" aria-current={current === "floating" ? "page" : undefined}>
          <span>05</span> Floating point
        </a>
        <a href="#alu" aria-current={current === "alu" ? "page" : undefined}>
          <span>06</span> 1-bit ALU
        </a>
        <a href="#alu32" aria-current={current === "alu32" ? "page" : undefined}>
          <span>07</span> 32-bit ALU
        </a>
        <a href="#registers" aria-current={current === "registers" ? "page" : undefined}>
          <span>08</span> Register file
        </a>
        <a href="#virtualization" aria-current={current === "virtualization" ? "page" : undefined}>
          <span>09</span> Process virtualization
        </a>
        <a href="#memory" aria-current={current === "memory" ? "page" : undefined}>
          <span>10</span> Memory virtualization
        </a>
        <a href="#concurrency" aria-current={current === "concurrency" ? "page" : undefined}>
          <span>11</span> Concurrency
        </a>
        <a href="#persistence" aria-current={current === "persistence" ? "page" : undefined}>
          <span>12</span> Persistence
        </a>
      </nav>
    </header>
  );
}
