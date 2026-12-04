import { getEnv } from "./env.js";
import { buildServer } from "./server.js";

const env = getEnv();
const app = await buildServer();

try {
  // 0.0.0.0 is required on Render.
  await app.listen({ host: "0.0.0.0", port: env.PORT });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
