// The setup of the authenticator app under way (#401): what the server gave
// once at „Einrichten“, the address of the QR code and the secret, kept in
// this page only until the first code confirms it, the account signs out
// (session.ts, render.ts) or the page goes.
export const totpSetup: { uri: string | null; secret: string | null } = $state({
  uri: null,
  secret: null,
});

/** Forgets the setup under way. */
export function endTotpSetup(): void {
  totpSetup.uri = null;
  totpSetup.secret = null;
}

/**
 * The dark modules of the QR code of `text`, row by row, drawn as an SVG by
 * the box, without HTML from the library. The library is loaded when the
 * setup shows its code, in a chunk of its own, not with the page (#482, D6).
 */
export async function qrModules(text: string): Promise<boolean[][]> {
  const { default: qrcode } = await import('qrcode-generator');
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  return Array.from({ length: n }, (_, r) =>
    Array.from({ length: n }, (_, c) => qr.isDark(r, c)),
  );
}
