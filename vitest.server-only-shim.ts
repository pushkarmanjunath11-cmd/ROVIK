// Next's webpack config substitutes `server-only` with a no-op when bundling server code;
// vitest has no such substitution, so it is aliased here instead of failing every test
// that transitively imports a module guarded by `import "server-only"`.
export {};
