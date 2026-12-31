import { createClient } from "npm:@supabase/supabase-js@2.121.0";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

const responder = (cuerpo: unknown, status = 200) =>
  Response.json(cuerpo, { status, headers: cors });

function claveDeServicio(): string {
  const claves = Deno.env.get("SUPABASE_SECRET_KEYS");
  const parseadas = claves ? JSON.parse(claves) : undefined;
  return parseadas?.default ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
}

const admin = createClient(Deno.env.get("SUPABASE_URL")!, claveDeServicio(), {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function altaDisponible(): Promise<boolean> {
  const { data, error } = await admin.rpc("alta_disponible");
  if (error) throw new Error(`alta_disponible: ${error.code}`);
  return data === true;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function leerPedido(cuerpo: unknown) {
  if (!cuerpo || typeof cuerpo !== "object") return null;
  const c = cuerpo as Record<string, unknown>;
  const texto = (k: string) => (typeof c[k] === "string" ? (c[k] as string) : "");
  const email = texto("email").trim().toLowerCase();
  const contrasena = texto("contrasena");
  const alta = {
    hogar_id: texto("hogarId"),
    membresia_id: texto("membresiaId"),
    bebe_id: texto("bebeId"),
    nombre_cuidador: texto("nombreCuidador").trim(),
    nombre_bebe: texto("nombreBebe").trim(),
    fecha_nacimiento: texto("fechaNacimiento"),
    zona_horaria: texto("zonaHoraria"),
  };
  const valido =
    email.length <= 254 &&
    contrasena.length >= 8 &&
    [alta.hogar_id, alta.membresia_id, alta.bebe_id].every((id) => UUID.test(id)) &&
    [alta.nombre_cuidador, alta.nombre_bebe].every((n) => n.length > 0 && n.length <= 80) &&
    /^\d{4}-\d{2}-\d{2}$/.test(alta.fecha_nacimiento) &&
    alta.zona_horaria.length > 0 &&
    alta.zona_horaria.length <= 64;
  return valido ? { email, contrasena, alta } : null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  try {
    if (req.method === "GET") return responder({ disponible: await altaDisponible() });
    if (req.method !== "POST") return responder({ error: "metodo_no_permitido" }, 405);

    if (!(await altaDisponible())) return responder({ error: "alta_cerrada" }, 409);

    const pedido = leerPedido(await req.json().catch(() => null));
    if (!pedido) return responder({ error: "datos_invalidos" }, 400);

    const validacion = await admin.rpc("alta_valida", {
      zona: pedido.alta.zona_horaria,
      nacimiento: pedido.alta.fecha_nacimiento,
    });
    if (validacion.error) throw new Error(`alta_valida: ${validacion.error.code}`);
    if (validacion.data !== true) return responder({ error: "datos_invalidos" }, 400);

    // El trigger `fundar_hogar` crea el hogar en la misma transacción que la cuenta.
    const { data, error } = await admin.auth.admin.createUser({
      email: pedido.email,
      password: pedido.contrasena,
      email_confirm: true,
      app_metadata: { alta_hogar: pedido.alta },
    });
    if (error) {
      if (!(await altaDisponible())) return responder({ error: "alta_cerrada" }, 409);
      if (error.status === 400 || error.status === 422) {
        console.warn("bootstrap-hogar rechazado", error.code ?? error.status);
        return responder({ error: "datos_invalidos" }, 400);
      }
      throw new Error(`createUser: ${error.code ?? error.status}`);
    }

    const { data: hogar } = await admin
      .from("hogares")
      .select("id")
      .eq("administrador_id", data.user.id)
      .maybeSingle();
    if (!hogar) {
      await admin.auth.admin.deleteUser(data.user.id);
      throw new Error("el trigger fundar_hogar no se ejecutó");
    }
    return responder({ hogarId: hogar.id }, 201);
  } catch (e) {
    console.error("bootstrap-hogar", e instanceof Error ? e.message : "error");
    return responder({ error: "error_servidor" }, 500);
  }
});
