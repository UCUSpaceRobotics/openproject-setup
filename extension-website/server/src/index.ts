import { Cron } from "croner";
import { app } from "./app";
import { findOpUser } from "./auth";
import { db, ensureDatabase, migrate } from "./db";
import { syncAll } from "./sync";

await ensureDatabase();
await migrate();

// First admin: bootstrap from env (they must be an admin in OpenProject).
const { BOOTSTRAP_ADMIN_LOGIN: login, BOOTSTRAP_ADMIN_PASSWORD: password } = process.env;
if (login && password) {
  const u = await findOpUser(login);
  if (!u?.admin) {
    console.warn(`Bootstrap admin "${login}" is not an active admin in OpenProject; skipped`);
  } else {
    const hash = await Bun.password.hash(password);
    await db`insert into app_users (login, password_hash) values (${u.login}, ${hash}) on conflict (login) do nothing`;
  }
}

// Every 30 minutes (:00 and :30). `protect` skips a tick if the previous run is still going.
new Cron("*/30 * * * *", { protect: true }, syncAll);

app.listen(Number(process.env.PORT ?? 3000));
console.log(`calsync listening on :${process.env.PORT ?? 3000}`);
