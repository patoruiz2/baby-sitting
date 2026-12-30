import type { SelectHTMLAttributes } from "react";
import { MarcoCampo, useMarco } from "./campo";

type Props = SelectHTMLAttributes<HTMLSelectElement> & {
  etiqueta: string;
  opciones: string[];
  error?: string;
};

export function Selector({ etiqueta, opciones, error, ...props }: Props) {
  const marco = useMarco({ error });
  return (
    <MarcoCampo id={marco.id} etiqueta={etiqueta} nota={marco.nota} error={error}>
      <select {...marco.control} {...props}>
        {opciones.map((o) => (
          <option key={o} value={o}>
            {o.replaceAll("_", " ")}
          </option>
        ))}
      </select>
    </MarcoCampo>
  );
}
