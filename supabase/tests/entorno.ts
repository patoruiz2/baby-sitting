import { execSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { PedidoAlta } from "../../src/platform/servidor";
import { crearServidorSupabase } from "../../src/platform/servidor-supabase";

function leerEstadoLocal(): Record<string, string> {
  const salida = execSync("supabase status -o env", { encoding: "utf8", stdio: "pipe" });
  return Object.fromEntries(
    [...salida.matchAll(/^(\w+)="?([^"\r\n]*)"?$/gm)].map((m) => [m[1]!, m[2]!]),
  );
}

const estado = leerEstadoLocal();
export const url = estado.API_URL!;
export const clavePublica = estado.PUBLISHABLE_KEY!;
const mailpit = estado.MAILPIT_URL!;

// Estas pruebas borran todos los datos: nunca deben correr contra un proyecto remoto.
if (!["127.0.0.1", "localhost"].includes(new URL(url).hostname)) {
  throw new Error("Las pruebas de servidor solo corren contra Supabase local.");
}

const opciones = { auth: { persistSession: false, autoRefreshToken: false } };
export const admin = createClient(url, estado.SECRET_KEY!, opciones);
export const clienteAnonimo = () => createClient(url, clavePublica, opciones);

export const servidorReal = () =>
  crearServidorSupabase({ url, clavePublica, origen: "http://localhost:5173", persistirSesion: false });

export function pedidoAlta(cambios: Partial<PedidoAlta> = {}): PedidoAlta {
  return {
    email: "ana@example.com",
    contrasena: "una-clave-larga",
    hogarId: crypto.randomUUID(),
    membresiaId: crypto.randomUUID(),
    bebeId: crypto.randomUUID(),
    nombreCuidador: "Ana",
    nombreBebe: "Luli",
    fechaNacimiento: "2026-10-05",
    zonaHoraria: "America/Buenos_Aires",
    ...cambios,
  };
}

export async function vaciarServidor() {
  const { error } = await admin.from("hogares").delete().not("id", "is", null);
  if (error) throw error;
  const { data } = await admin.auth.admin.listUsers({ perPage: 1000 });
  await Promise.all(data.users.map((u) => admin.auth.admin.deleteUser(u.id)));
  await fetch(`${mailpit}/api/v1/messages`, { method: "DELETE" });
}

export async function cantidadDeCuentas() {
  const { data, error } = await admin.auth.admin.listUsers();
  if (error) throw error;
  return data.users.length;
}

export async function clienteCon(email: string, password: string): Promise<SupabaseClient> {
  const cliente = clienteAnonimo();
  const { error } = await cliente.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return cliente;
}

export async function crearCuenta(email: string, confirmar = true) {
  const password = "otra-clave-larga";
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: confirmar });
  if (error) throw error;
  // Una cuenta sin confirmar no puede iniciar sesión (Auth la rechaza), así que
  // solo se loguea cuando quedó confirmada.
  return { id: data.user.id, cliente: confirmar ? await clienteCon(email, password) : undefined };
}

/** Simula que los enlaces de recuperación se enviaron hace `minutos`. */
export function envejecerEnlaces(minutos: number) {
  const carpeta = mkdtempSync(join(tmpdir(), "prueba-sql-"));
  const archivo = join(carpeta, "consulta.sql");
  writeFileSync(
    archivo,
    `update auth.users set recovery_sent_at = now() - interval '${Math.trunc(minutos)} minutes';`,
  );
  try {
    execSync(`supabase db query --file "${archivo}"`, { stdio: "pipe" });
  } finally {
    rmSync(carpeta, { recursive: true, force: true });
  }
}

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

const enlaceDeRecuperacion = /\/recuperar-contrasena\?token_hash=([\w-]+)/;
const enlaceDeInvitacion = /[?&]invitacion=([\w-]+)/;

/** HTML de los emails del buzón, en el orden en que Mailpit los lista. */
async function htmlsRecibidos(email: string): Promise<string[]> {
  const lista = await (await fetch(`${mailpit}/api/v1/search?query=to:${email}`)).json();
  const htmls: string[] = [];
  for (const mensaje of lista.messages ?? []) {
    const detalle = await (await fetch(`${mailpit}/api/v1/message/${mensaje.ID}`)).json();
    htmls.push(detalle.HTML ?? "");
  }
  return htmls;
}

async function emailRecibido(email: string): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const html = (await htmlsRecibidos(email))[0];
    if (html) return html;
    await esperar(250);
  }
  throw new Error(`No llegó el email a ${email}.`);
}

export async function tokenDeRecuperacion(email: string): Promise<string> {
  // Se sondea hasta que el enlace esté en el cuerpo: que el mensaje aparezca en
  // Mailpit no garantiza que su HTML ya esté poblado.
  let llegaron = false;
  for (let i = 0; i < 40; i++) {
    const htmls = await htmlsRecibidos(email);
    llegaron ||= htmls.length > 0;
    for (const html of htmls) {
      const token = enlaceDeRecuperacion.exec(html)?.[1];
      if (token) return token;
    }
    await esperar(250);
  }
  if (!llegaron) throw new Error(`No llegó el email a ${email}.`);
  throw new Error("El email no trae el enlace de recuperación.");
}

/**
 * Tokens de los enlaces de invitación que llegaron al buzón, en orden de envío.
 * Mailpit puede tardar en entregar el email tras el envío (en CI, con todo
 * recién arrancado, los primeros emails no estaban al leer una sola vez), así
 * que se sondea hasta juntar `cantidadEsperada` tokens o agotar el plazo; en
 * ese caso devuelve los que haya y la aserción del test muestra la diferencia.
 */
export async function tokensDeInvitacion(email: string, cantidadEsperada = 1): Promise<string[]> {
  let tokens: string[] = [];
  for (let i = 0; i < 40; i++) {
    tokens = [];
    for (const html of await htmlsRecibidos(email)) {
      const token = enlaceDeInvitacion.exec(html)?.[1];
      if (token) tokens.push(token);
    }
    if (tokens.length >= cantidadEsperada) return tokens;
    await esperar(250);
  }
  return tokens;
}

export async function tokenDeInvitacion(email: string): Promise<string> {
  const tokens = await tokensDeInvitacion(email);
  const token = tokens.at(-1);
  if (!token) throw new Error("El email no trae el enlace de invitación.");
  return token;
}

/**
 * Igual que con la recuperación: en un arranque en frío Auth puede enviar su
 * email genérico de invitación durante unos segundos (sin nuestro enlace), así
 * que antes de las pruebas se invita hasta que llegue un email con el nuestro.
 * Ojo: este archivo puede correr antes que `alta.test.ts`, así que su espera
 * no cubre a la invitación aunque sea la misma ventana de arranque.
 */
export async function esperarPlantillaDeInvitacion() {
  try {
    for (let i = 0; i < 12; i++) {
      const email = `plantilla-invitacion${i}@example.com`;
      const { error } = await admin.auth.admin.inviteUserByEmail(email);
      if (error) throw error;
      if (enlaceDeInvitacion.test(await emailRecibido(email))) return;
      await esperar(2000);
    }
    throw new Error("Auth no cargó la plantilla de invitación.");
  } finally {
    await vaciarServidor();
  }
}

/**
 * Si Auth arranca antes que el servidor de plantillas, envía su email por
 * defecto hasta reintentar unos 10 s después. Espera a que use el nuestro.
 */
export async function esperarPlantillaDeRecuperacion() {
  const servidor = servidorReal();
  try {
    for (let i = 0; i < 12; i++) {
      const email = `plantilla${i}@example.com`;
      const { error } = await admin.auth.admin.createUser({ email, email_confirm: true });
      if (error) throw error;
      await servidor.pedirRecuperacion(email);
      if (enlaceDeRecuperacion.test(await emailRecibido(email))) return;
      await esperar(2000);
    }
    throw new Error("Auth no cargó la plantilla de recuperación.");
  } finally {
    await vaciarServidor();
  }
}
