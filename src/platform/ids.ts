export type GenerarId = () => string;

export const generarUuid: GenerarId = () => crypto.randomUUID();
