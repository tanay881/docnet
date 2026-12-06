import "dotenv/config";
import { createApp } from "./app.js";
import { loadConfig } from "./config/config.js";

const config = loadConfig();
const app = createApp(config);

try {
  await app.listen({
    host: config.host,
    port: config.port,
  });
} catch (error) {
  app.log.error(error, "Failed to start the DocNet API.");
  process.exitCode = 1;
}
