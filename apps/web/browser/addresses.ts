// Ports no dev server or other app's browser suite uses.
export const appPort = 3110;
// WebAuthn takes a host name, not an IP address, as the passkey's domain.
export const appOrigin = `http://localhost:${appPort}`;
/** The suite's own server: it seeds wardrobes and stands in for Claude and OpenAI. */
export const controlPort = 3111;
export const controlOrigin = `http://127.0.0.1:${controlPort}`;
