/** Muestra un número canónico con coma decimal. */
export function formatearNumero(valor: number, decimales?: number): string {
  return new Intl.NumberFormat("es-AR", {
    minimumFractionDigits: decimales ?? 0,
    maximumFractionDigits: decimales ?? 2,
    useGrouping: false,
  }).format(valor);
}
