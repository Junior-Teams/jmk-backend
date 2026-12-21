import { app } from "./app.js";
import { config } from "./config.js";

const server = app.listen(config.port, config.host, () => {
  console.log(`jmk-backend jalan di http://${config.host}:${config.port}`);
  console.log(`AI provider mode: ${config.ai.provider}`);
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
  });
}
