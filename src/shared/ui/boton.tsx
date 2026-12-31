import type { ButtonHTMLAttributes } from "react";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & { variante?: "principal" | "enlace" };

const estilos = {
  principal: "w-full rounded-xl bg-acento px-4 font-semibold text-sobre-acento",
  enlace: "px-2 text-acento underline underline-offset-4",
};

export function Boton({ variante = "principal", type = "button", ...props }: Props) {
  return (
    <button
      type={type}
      className={`min-h-12 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acento disabled:opacity-60 ${estilos[variante]}`}
      {...props}
    />
  );
}
