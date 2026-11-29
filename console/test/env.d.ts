// Vite's import.meta.glob, which vitest provides. The tests use it to read the
// fixtures and the console's own files without Node's types.
interface ImportMeta {
  glob<T = unknown>(
    patterns: string | string[],
    options: { eager: true; import?: string; query?: string },
  ): Record<string, T>;
}
