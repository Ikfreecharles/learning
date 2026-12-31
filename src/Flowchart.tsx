import type { ComponentProps } from "react";

type FlowchartProps = ComponentProps<"svg"> & { viewBox: string };

export function Flowchart({ className = "", ...props }: FlowchartProps) {
  return <svg textAnchor="middle" {...props} className={`flowchart ${className}`} />;
}
