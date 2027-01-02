import { useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from "react";

interface PropsMarco {
  etiqueta: string;
  ayuda?: string;
  error?: string;
}

interface PropsControl {
  id: string;
  className: string;
  "aria-invalid"?: true;
  "aria-describedby"?: string;
}

function Marco({ etiqueta, ayuda, error, children }: PropsMarco & { children: (c: PropsControl) => ReactNode }) {
  const id = useId();
  const nota = error ?? ayuda;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="font-medium">
        {etiqueta}
      </label>
      {children({
        id,
        className:
          "min-h-12 w-full rounded-xl border border-borde bg-superficie px-3 text-base text-texto focus:outline-2 focus:outline-acento aria-invalid:border-error",
        "aria-invalid": error ? true : undefined,
        "aria-describedby": nota ? `${id}-nota` : undefined,
      })}
      {nota && (
        <p id={`${id}-nota`} role={error ? "alert" : undefined} className={`text-sm ${error ? "text-error" : "text-tenue"}`}>
          {nota}
        </p>
      )}
    </div>
  );
}

export function Campo({ etiqueta, ayuda, error, ...props }: PropsMarco & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <Marco etiqueta={etiqueta} ayuda={ayuda} error={error}>
      {(control) => <input {...control} {...props} />}
    </Marco>
  );
}

export function CampoSelector({
  etiqueta,
  ayuda,
  error,
  opciones,
  opcionVacia,
  ...props
}: PropsMarco &
  SelectHTMLAttributes<HTMLSelectElement> & { opciones: string[]; opcionVacia?: string }) {
  return (
    <Marco etiqueta={etiqueta} ayuda={ayuda} error={error}>
      {(control) => (
        <select {...control} {...props}>
          {opcionVacia !== undefined && <option value="">{opcionVacia}</option>}
          {opciones.map((o) => (
            <option key={o} value={o}>
              {o.replaceAll("_", " ")}
            </option>
          ))}
        </select>
      )}
    </Marco>
  );
}
