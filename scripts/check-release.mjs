import { checkLaunch } from "./check-launch.mjs";
import { loadEnv } from "vite";
const env = loadEnv("production", process.cwd(), "VITE_");
const fail = (msg) => {
  throw new Error(msg);
};
for (const [name, value] of Object.entries(env)) {
  if (/SECRET|SERVICE_ROLE|PASSWORD|PRIVATE_KEY/i.test(name) || value.startsWith("sb_secret_"))
    fail("Uma credencial privada não pode ser incluída no navegador.");
}
await checkLaunch(env);
