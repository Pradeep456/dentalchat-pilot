import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      return nextResolve(new URL(`../src/${specifier.slice(2)}.ts`, import.meta.url).href, context);
    }
    if (specifier === "next/headers") {
      return nextResolve(new URL("./cookies.mjs", import.meta.url).href, context);
    }
    if (specifier === "next/server") {
      return { url: "data:text/javascript,export%20async%20function%20connection()%7B%7D", shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});
