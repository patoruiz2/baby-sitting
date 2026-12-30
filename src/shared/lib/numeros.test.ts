import { expect, it } from "vitest";
import { formatearNumero } from "./numeros";

it("muestra los decimales con coma", () => {
  expect(formatearNumero(37.5)).toBe("37,5");
  expect(formatearNumero(4, 1)).toBe("4,0");
  expect(formatearNumero(120)).toBe("120");
});
