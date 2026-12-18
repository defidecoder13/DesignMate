import { defineConfig } from "vite";

export default defineConfig({
  worker: {
    format: "es",
  },
  build: {
    rollupOptions: {
      input: {
        main: new URL("./index.html", import.meta.url).pathname,
        studio: new URL("./studio.html", import.meta.url).pathname,
      },
    },
  },
});
