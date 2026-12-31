# Cuidado del bebé

PWA para que dos cuidadores de un bebé compartan el cuidado: registrar eventos (tomas, pañales, sueño, salud, crecimiento), seguir una rutina diaria, repartir turnos y tener a mano la información útil (pediatra, guías, emergencias).

**Estado:** base de la app. Alta única del hogar, ingreso, recuperación de contraseña y vista «Hoy» vacía que abre sin red.

El vocabulario del dominio está en [GLOSSARY.md](GLOSSARY.md).

Las referencias canónicas se guardan solo en local, fuera de git:

- Spec v1: `.scratch/cuidado-bebe/spec.md`
- Mapa de decisiones: `.scratch/cuidado-bebe/map.md`

Si algo no está ahí o en el spec, no está decidido.

## Desarrollo local

Requiere Node 24, pnpm y Docker.

```sh
pnpm install
pnpm supabase:start
pnpm exec supabase status   # muestra la URL y la clave pública
```

Copiá `.env.example` a `.env.local` y completá `VITE_SUPABASE_ANON_KEY` con la clave pública (`PUBLISHABLE_KEY`). Después:

```sh
pnpm dev
```

Los emails de recuperación locales llegan a http://127.0.0.1:54324.

## Verificación

| Comando | Qué cubre |
|---|---|
| `pnpm typecheck` | Tipos |
| `pnpm test` | Casos de uso con servidor falso y UI con Dexie sobre `fake-indexeddb` |
| `pnpm test:servidor` | Alta, acceso y RLS contra Supabase local. **Borra los datos locales.** |
| `pnpm build` | Build de producción con service worker |
| `pnpm preview` | Sirve el build para probar el modo sin red |

## Estructura

- `src/app/`: shell y navegación.
- `src/features/<feature>/`: `components`, `hooks`, `application` y `data`.
- `src/platform/`: Dexie, Supabase, reloj e ids.
- `src/shared/`: componentes y utilidades sin dominio.
- `supabase/`: migraciones, Edge Functions y pruebas de servidor.

## Puesta en producción

1. Crear el proyecto de Supabase en São Paulo.
2. Desactivar el registro público en Auth («Allow new users to sign up»), dejando habilitado el proveedor de email, y fijar un mínimo de 8 caracteres para la contraseña.
3. Aplicar las migraciones y desplegar la función `bootstrap-hogar`.
4. Configurar la Site URL y agregar `<dominio>/recuperar-contrasena` a las Redirect URLs.
5. Copiar el asunto y el contenido de `supabase/templates/recuperacion.html` a la plantilla «Reset password». La app espera ese enlace con `token_hash`. Mantener el vencimiento de los enlaces de email («Email OTP expiration») en 3600 segundos, el mismo plazo que usa `enlace_recuperacion_vigente`.
6. Publicar `dist/` en Cloudflare Pages con `pnpm build` y solo las dos variables de `.env.example`.
7. Crear el hogar apenas se publique: hasta entonces, cualquiera que llegue a la URL puede hacer el alta única.
