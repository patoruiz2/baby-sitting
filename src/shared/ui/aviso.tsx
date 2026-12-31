import type { ReactNode } from "react";

export function Aviso({ tipo = "error", children }: { tipo?: "error" | "info"; children: ReactNode }) {
  if (!children) return null;
  return (
    <p
      role={tipo === "error" ? "alert" : "status"}
      className={`rounded-xl border px-4 py-3 ${tipo === "error" ? "border-error text-error" : "border-borde bg-superficie"}`}
    >
      {children}
    </p>
  );
}
