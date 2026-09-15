import { registerHooks } from 'node:module';

/**
 * Lets Node resolve the app's extensionless relative imports (`./auth.schema`),
 * which Vite resolves and Node's ESM resolver does not. Preloaded with
 * `--import` by the `db:seed` script, the one plain-Node consumer.
 */
registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      // Only the extensionless-relative case; anything else is a genuine typo.
      if (specifier.startsWith('.') && !/\.[mc]?[jt]s$/.test(specifier)) {
        return nextResolve(`${specifier}.ts`, context);
      }
      throw error;
    }
  }
});
