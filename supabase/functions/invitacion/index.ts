import { createClient } from "npm:@supabase/supabase-js@2.121.0";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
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

const acciones = new Set(["pedir", "reenviar", "revocar"]);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Busca una cuenta por email listando usuarios (sin búsqueda por email en el admin API). */
async function usuarioPorEmail(email: string) {
  for (let pagina = 1; pagina <= 10; pagina++) {
    const { data, error } = await admin.auth.admin.listUsers({ page: pagina, perPage: 100 });
    if (error) throw new Error(`listUsers: ${error.code ?? error.status}`);
    const usuario = data.users.find((u) => u.email === email);
    if (usuario) return usuario;
    if (data.users.length < 100) return null;
  }
  return null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  try {
    if (req.method !== "POST") return responder({ error: "metodo_no_permitido" }, 405);

    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    if (!token) return responder({ error: "no_sesion" }, 401);
    const { data: usuario, error: errorSesion } = await admin.auth.getUser(token);
    if (errorSesion || !usuario.user) return responder({ error: "no_sesion" }, 401);

    const cuerpo = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const accion = typeof cuerpo?.accion === "string" ? cuerpo.accion : "";
    const email = typeof cuerpo?.email === "string" ? cuerpo.email.trim().toLowerCase() : "";
    if (!acciones.has(accion) || email.length > 254 || !EMAIL.test(email)) {
      return responder({ error: "datos_invalidos" }, 400);
    }

    // Solo el administrador invita, reenvía o revoca: la RPC corre con el RLS
    // de quien llama y devuelve su hogar administrado (o null si no lo es).
    // Se llama por REST con el token de quien llamó (el cliente del service role
    // mandaría su propio Authorization y PostgREST correría la RPC como admin).
    const respuestaHogar = await fetch(
      `${Deno.env.get("SUPABASE_URL")}/rest/v1/rpc/administra_hogar`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          apikey: claveDeServicio(),
          "Content-Type": "application/json",
        },
        body: "{}",
      },
    );
    const hogarId = (await respuestaHogar.json()) as string | null;
    if (!respuestaHogar.ok) {
      throw new Error(`administra_hogar: ${respuestaHogar.status}`);
    }
    if (!hogarId) return responder({ error: "sin_permisos" }, 403);

    const { data: pendiente } = await admin
      .from("membresias")
      .select("id, usuario_id")
      .eq("hogar_id", hogarId)
      .eq("estado", "invitado")
      .eq("email", email)
      .maybeSingle();

    if (accion === "revocar") {
      if (!pendiente) return responder({ error: "invitacion_inexistente" }, 404);
      // Solo se borra la cuenta si la creó la invitación: si el email ya existía
      // (p. ej. miembro activo de otro hogar), borrarla cascón sobre otras
      // membresías. En ese caso basta invalidar la fila de este hogar.
      const { count } = await admin
        .from("membresias")
        .select("id", { count: "exact", head: true })
        .eq("usuario_id", pendiente.usuario_id)
        .neq("hogar_id", hogarId);
      if (count) {
        const { error: errorFila } = await admin.from("membresias").delete().eq("id", pendiente.id);
        if (errorFila) throw new Error(`membresias: ${errorFila.code}`);
      } else {
        // Borrar la cuenta invalida la invitación; la fila de membresía se va en cascón.
        // Si la cuenta ya había desaparecido, basta borrar la fila.
        const { error: errorBorrar } = await admin.auth.admin.deleteUser(pendiente.usuario_id);
        if (errorBorrar && errorBorrar.status !== 404) {
          throw new Error(`deleteUser: ${errorBorrar.code ?? errorBorrar.status}`);
        }
        const { error: errorFila2 } = await admin.from("membresias").delete().eq("id", pendiente.id);
        if (errorFila2) throw new Error(`membresias: ${errorFila2.code}`);
      }
      return responder({ ok: true });
    }

    if (accion === "reenviar") {
      if (!pendiente) return responder({ error: "invitacion_inexistente" }, 404);
      // Reenviar reemite el enlace: la fila de membresía sigue siendo la misma.
    } else {
      if (pendiente) return responder({ error: "invitacion_repetida" }, 409);
      // Una cuenta existente se vuelve a invitar; una membresía activa ya es
      // miembro. No hay búsqueda por email en el admin API: se listan las
      // cuentas (un hogar de a dos no llega ni a una página).
      const usuario = await usuarioPorEmail(email);
      if (usuario) {
        // Invitar al propio email del administrador no es pendiente (es activo):
        // el conteo incluye "invitado", así que el error es correcto salvo que
        // el administrador ya hubiera sido invitado a este mismo hogar.
        const { count } = await admin
          .from("membresias")
          .select("id", { count: "exact", head: true })
          .eq("hogar_id", hogarId)
          .eq("usuario_id", usuario.id)
          .in("estado", ["activo", "invitado"]);
        if (count) return responder({ error: "invitacion_repetida" }, 409);
      }
    }

    // La invitación de Auth crea la cuenta (si falta) y manda el email con el
    // enlace de un solo uso. Sobre un usuario existente reemite el token.
    const { data: invitacion, error: errorInvitacion } = await admin.auth.admin.inviteUserByEmail(email);
    if (errorInvitacion) throw new Error(`inviteUserByEmail: ${errorInvitacion.code}`);

    if (accion === "pedir") {
      const { error: errorFila } = await admin.from("membresias").insert({
        id: crypto.randomUUID(),
        hogar_id: hogarId,
        usuario_id: invitacion.user.id,
        email,
        nombre_visible: null,
        rol: "cuidador",
        estado: "invitado",
      });
      if (errorFila) throw new Error(`membresias: ${errorFila.code}`);
    }
    return responder({ ok: true });
  } catch (e) {
    console.error("invitacion", e instanceof Error ? e.message : "error");
    return responder({ error: "error_servidor" }, 500);
  }
});