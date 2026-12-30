/** Rechaza una clave de servicio puesta por error en la configuración del cliente. */
export function esClavePublica(clave: string): boolean {
  if (clave.startsWith("sb_secret_")) return false;
  const carga = clave.split(".")[1];
  if (!carga) return true;
  try {
    const { role } = JSON.parse(atob(carga.replaceAll("-", "+").replaceAll("_", "/")));
    return role !== "service_role";
  } catch {
    return true;
  }
}
