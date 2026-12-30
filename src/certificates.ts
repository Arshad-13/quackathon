import tls from "node:tls";

/**
 * Some Windows antivirus programs scan HTTPS with their own certificate. Windows trusts it but Node
 * does not, so Produck can't be reached. This adds the certificates Windows trusts to Node's own.
 * Certificate checking stays on.
 */
export function trustWindowsCertificates(): void {
  // Older releases of Node 24 can't set the list.
  if (process.platform !== "win32" || !tls.setDefaultCACertificates) return;
  try {
    tls.setDefaultCACertificates([...tls.getCACertificates("default"), ...tls.getCACertificates("system")]);
  } catch {
    // Node keeps its own list.
  }
}
