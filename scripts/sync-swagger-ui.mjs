import { copyFile, mkdir } from "node:fs/promises";
import { resolve } from "node:path";

const packageDirectory = resolve("node_modules/swagger-ui-react");
const publicDirectory = resolve("public/vendor");

await mkdir(publicDirectory, { recursive: true });
await Promise.all([
  copyFile(resolve(packageDirectory, "swagger-ui-bundle.js"), resolve(publicDirectory, "swagger-ui-bundle.js")),
  copyFile(resolve(packageDirectory, "LICENSE"), resolve(publicDirectory, "swagger-ui.LICENSE.txt")),
]);
