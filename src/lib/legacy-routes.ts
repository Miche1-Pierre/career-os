/**
 * Old addresses that moved, answered by the server with a redirect before any page is drawn (next.config.ts).
 * No imports: next.config.ts loads this file.
 */
export const LEGACY_REDIRECTS: { source: string; destination: string; permanent: false }[] = [
  // The CVs moved into Documents (the editor too).
  { source: "/cv", destination: "/documents?kind=cv", permanent: false },
  { source: "/cv/:id", destination: "/documents/cv/:id", permanent: false },
  { source: "/documents/cv", destination: "/documents?kind=cv", permanent: false },
];

/** Where an old address leads (null when it did not move). Same rules as the server, for the tests. */
export function resolveLegacyRedirect(pathname: string): string | null {
  const path = pathname.replace(/\/+$/, "") || "/";
  for (const rule of LEGACY_REDIRECTS) {
    const pattern = new RegExp(`^${rule.source.replace(/:(\w+)/g, "(?<$1>[^/]+)")}$`);
    const match = pattern.exec(path);
    if (match) return rule.destination.replace(/:(\w+)/g, (_, name: string) => match.groups?.[name] ?? "");
  }
  return null;
}
