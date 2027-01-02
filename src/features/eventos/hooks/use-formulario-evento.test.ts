import { describe, expect, it } from "vitest";
import { construirCampos } from "./use-formulario-evento";

// Hallazgo de QA del PR #7: el formulario de Crecimiento aceptaba valores
// inválidos (peso 60, talla 150, perímetro "abc") y los guardaba como null,
// porque comparaba el resultado de `parsearNumero()` (que devuelve
// `number | null`) con `undefined`. Estos casos fijan la validación de campos.

describe("construirCampos: crecimiento", () => {
  it("rechaza el caso de QA: peso 60, talla 150 y perímetro 'abc'", () => {
    const r = construirCampos("crecimiento", "medicación", {
      peso_kg: "60",
      talla_cm: "150",
      perimetro_cm: "abc",
    });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errores.peso_kg).toBeTruthy();
    expect(r.errores.talla_cm).toBeTruthy();
    expect(r.errores.perimetro_cm).toBeTruthy();
  });

  it("rechaza un valor no numérico en vez de guardarlo como null", () => {
    const r = construirCampos("crecimiento", "medicación", {
      peso_kg: "abc",
      talla_cm: "",
      perimetro_cm: "",
    });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errores.peso_kg).toBeTruthy();
    expect(r.errores.crecimiento).toBeUndefined();
  });

  it("acepta los tres valores con coma decimal y un decimal por campo", () => {
    const r = construirCampos("crecimiento", "medicación", {
      peso_kg: "8,5",
      talla_cm: "68,0",
      perimetro_cm: "35,5",
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.datos).toEqual({ peso_kg: 8.5, talla_cm: 68, perimetro_cm: 35.5 });
  });

  it("rechaza dos decimales", () => {
    const r = construirCampos("crecimiento", "medicación", {
      peso_kg: "8,55",
      talla_cm: "",
      perimetro_cm: "",
    });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errores.peso_kg).toBeTruthy();
  });

  it("exige al menos un valor", () => {
    const r = construirCampos("crecimiento", "medicación", {
      peso_kg: "",
      talla_cm: "",
      perimetro_cm: "",
    });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errores.crecimiento).toBeTruthy();
  });

  it("guarda sólo los campos con valor, sin claves null ni undefined", () => {
    const r = construirCampos("crecimiento", "medicación", {
      peso_kg: "",
      talla_cm: "68,0",
      perimetro_cm: "",
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.datos).toEqual({ talla_cm: 68 });
    expect("peso_kg" in r.datos).toBe(false);
    expect("perimetro_cm" in r.datos).toBe(false);
  });
});