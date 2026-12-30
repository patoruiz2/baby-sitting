# Cuidado del bebé

Proyecto para que dos cuidadores de un bebé compartan el cuidado: registrar eventos (tomas, pañales, sueño, salud, crecimiento), seguir una rutina diaria, repartir turnos y tener a mano la información útil (pediatra, guías, emergencias).

**Estado: spec v1 listo para implementar. Ticket 01 (modelo de dominio) implementado en código.**

El núcleo de dominio vive en `src/` (TypeScript): los casos de uso de evento, rutina, turnos y tareas con sus invariantes, sobre un repositorio en memoria con reloj e ids inyectables — el seam principal que define el spec en *Testing Decisions*. Todavía no hay UI, persistencia (Dexie/Supabase), sync ni notificaciones: eso son tickets posteriores.

```bash
npm test          # vitest: comportamiento observable de los casos de uso
npm run typecheck # tsc --noEmit
```

- [Glosario](GLOSSARY.md) — vocabulario canónico del dominio que usan el código y los tests.

El spec v1, el mapa de decisiones y los tickets de trabajo viven fuera del repo (`.scratch/` y `docs/` están en `.gitignore`): si algo no está ahí o en el spec, no está decidido.
