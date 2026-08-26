import * as esbuild from "esbuild";
import { execFile } from "node:child_process";

const buildConfig = {
  entryPoints: { main: "src/main.ts" },
  bundle: true,
  minify: true,
  platform: "browser",
  target: ["chrome90"],
  format: "iife",
  logLevel: "info",
  outdir: "dist",
  define: {
    __PLUGIN_VERSION__: JSON.stringify(process.env.npm_package_version ?? "0.1.0"),
  },
  plugins: [
    {
      name: "zip-plugin",
      setup(build) {
        build.onEnd((result) => {
          if (result.errors.length > 0) return;
          execFile(process.execPath, ["./pack-zip.cjs"], (error, stdout) => {
            if (error) {
              console.error(error);
              process.exitCode = 1;
              return;
            }
            console.log(stdout.trim());
          });
        });
      },
    },
  ],
};

await esbuild.build(buildConfig);
