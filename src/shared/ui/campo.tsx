import { useId, type InputHTMLAttributes, type ReactNode } from "react";

export const estiloControl =
  "min-h-12 w-full rounded-xl border border-borde bg-superficie px-3 text-base text-texto focus:outline-2 focus:outline-acento aria-invalid:border-error";

interface PropsMarco {
  etiqueta: string;
  ayuda?: string;
  error?: string;
}

export function useMarco({ ayuda, error }: Omit<PropsMarco, "etiqueta">) {
  const id = useId();
  const nota = error ?? ayuda;
  return {
    id,
    nota,
    control: {
      id,
      className: estiloControl,
      "aria-invalid": error ? true : undefined,
      "aria-describedby": nota ? `${id}-nota` : undefined,
    },
  };
}

export function MarcoCampo({
  id,
  etiqueta,
  nota,
  error,
  children,
}: {
  id: string;
  etiqueta: string;
  nota?: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="font-medium">
        {etiqueta}
      </label>
      {children}
      {nota && (
        <p
          id={`${id}-nota`}
          role={error ? "alert" : undefined}
          className={`text-sm ${error ? "text-error" : "text-tenue"}`}
        >
          {nota}
        </p>
      )}
    </div>
  );
}

export function Campo({
  etiqueta,
  ayuda,
  error,
  ...props
}: PropsMarco & InputHTMLAttributes<HTMLInputElement>) {
  const marco = useMarco({ ayuda, error });
  return (
    <MarcoCampo id={marco.id} etiqueta={etiqueta} nota={marco.nota} error={error}>
      <input {...marco.control} {...props} />
    </MarcoCampo>
  );
}
