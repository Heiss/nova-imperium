// The entry point of the browser client: only an import and the start call
// (#614). What starts, and in which order, is declared by the modules
// themselves (part.ts) and walked by bootstrap.ts; this file is run by the
// E2E suite.
import { startClient } from './bootstrap.ts';

startClient();
