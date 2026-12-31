import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { generarUuid } from "../platform/ids";
import { relojDelSistema, zonaHorariaDelDispositivo } from "../platform/reloj";
import { crearServidorSupabase } from "../platform/servidor-supabase";
import { Aviso } from "../shared/ui/aviso";
import { App } from "./app";
import "./estilos.css";
import { crearServicios } from "./servicios";

const url: string | undefined = import.meta.env.VITE_SUPABASE_URL;
const clavePublica: string | undefined = import.meta.env.VITE_SUPABASE_ANON_KEY;

const contenido =
  url && clavePublica ? (
    <BrowserRouter>
      <App
        servicios={crearServicios({
          servidor: crearServidorSupabase({ url, clavePublica, origen: window.location.origin }),
          reloj: relojDelSistema,
          generarId: generarUuid,
          zonaHorariaDispositivo: zonaHorariaDelDispositivo(),
        })}
      />
    </BrowserRouter>
  ) : (
    <main className="mx-auto max-w-md p-5">
      <Aviso>Falta configurar la conexión con el servidor.</Aviso>
    </main>
  );

createRoot(document.getElementById("raiz")!).render(<StrictMode>{contenido}</StrictMode>);
