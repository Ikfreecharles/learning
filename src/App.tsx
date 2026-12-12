import { lazy, Suspense, useEffect, useSyncExternalStore } from "react";
import { PipelineStudy } from "./pipeline/PipelineStudy";
import { Page } from "./Page";

const RiscvStudy = lazy(() => import("./riscv/RiscvStudy").then(m => ({ default: m.RiscvStudy })));

const studies = {
  riscv: { title: "A simplified single-cycle RISC-V datapath", component: RiscvStudy },
  pipeline: { title: "Five instructions in flight", component: PipelineStudy },
};

function subscribe(changed: () => void) {
  window.addEventListener("hashchange", changed);
  return () => window.removeEventListener("hashchange", changed);
}

export function App() {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash, () => "#riscv");
  const route = hash.slice(1);
  const study = route === "pipeline" ? studies[route] : studies.riscv;
  const Study = study.component;
  useEffect(() => {
    document.title = study.title + " — Anatomy";
  }, [study]);
  return <Page><Suspense fallback={<p>Loading study…</p>}><Study /></Suspense></Page>;
}
