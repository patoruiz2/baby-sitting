import { useEffect, useState } from "react";
import { Aviso } from "../../../shared/ui/aviso";
import { Boton } from "../../../shared/ui/boton";
import { Campo } from "../../../shared/ui/campo";
import type { InvitacionPendiente } from "../../../platform/servidor";
import { mensajeDeError } from "../application/errores";
import type { Hogar } from "../data/repositorio-hogar";
import { useModuloHogar } from "../hooks/use-acceso";

/** Invitaciones del hogar para el administrador: invitar, reenviar y revocar. */
export function GestionDeInvitaciones({ hogar }: { hogar: Hogar }) {
  const modulo = useModuloHogar();
  const [email, setEmail] = useState("");
  const [pendientes, setPendientes] = useState<InvitacionPendiente[]>([]);
  const [mensaje, setMensaje] = useState<string | undefined>();

  useEffect(() => {
    let vigente = true;
    modulo.invitacionesPendientes().then(
      (p) => vigente && setPendientes(p),
      () => vigente && setPendientes([]),
    );
    return () => {
      vigente = false;
    };
  }, [modulo]);

  if (hogar.cuidador.rol !== "administrador") {
    return (
      <p className="mt-6 rounded-2xl bg-superficie p-6 text-center text-tenue">
        Solo el administrador gestiona las invitaciones.
      </p>
    );
  }

  async function administrar(accion: () => Promise<unknown>, listo?: string) {
    try {
      await accion();
      setPendientes(await modulo.invitacionesPendientes());
      setMensaje(listo);
    } catch (e) {
      setMensaje(mensajeDeError(e));
    }
  }

  return (
    <div className="mt-6 flex flex-col gap-4">
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void administrar(() => modulo.invitar(email), `Te enviamos la invitación a ${email}.`);
        }}
      >
        <Campo
          etiqueta="Email del segundo cuidador"
          name="email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <Boton type="submit">Invitar</Boton>
      </form>

      <ul className="flex flex-col gap-3">
        {pendientes.map((p) => (
          <li
            key={p.id}
            className="flex items-center justify-between gap-3 rounded-2xl bg-superficie px-4 py-3"
          >
            <span>{p.email}</span>
            <span className="flex gap-2">
              <Boton
                onClick={() =>
                  void administrar(
                    () => modulo.reenviar(p.email!),
                    `Reenviamos el enlace a ${p.email}.`,
                  )
                }
              >
                Reenviar
              </Boton>
              <Boton onClick={() => void administrar(() => modulo.revocar(p.email!))}>
                Revocar
              </Boton>
            </span>
          </li>
        ))}
      </ul>
      {pendientes.length === 0 && (
        <p className="text-tenue">No hay invitaciones pendientes.</p>
      )}
      <Aviso tipo="info">{mensaje}</Aviso>
    </div>
  );
}