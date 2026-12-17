// Zamanlanmış temizlik Worker'ı (wrangler.cron.jsonc). Pages'te cron olmadığı için ayrıdır:
// hiç yeni hata bildirimi gelmese de client_errors kayıtları 30 günde silinir. HTTP ucu yoktur.
import { purgeClientErrors } from "../server/errorReport.js";

export default {
  async scheduled(_controller, env) {
    // Hata yakalanmaz: başarısız koşu Cloudflare panelinde "Error" görünmeli.
    await purgeClientErrors(env.DB).run();
  },
};
