// The id of this build (#560), set by vite.config.ts; „dev“ where no build
// set it (the unit tests).
declare const __NOVA_BUILD__: string | undefined;

export const BUILD: string =
  typeof __NOVA_BUILD__ === 'string' ? __NOVA_BUILD__ : 'dev';
