import { handleErrorReport } from "../../server/errorReport.js";

// İstemci hata bildirimi (src/core/errorReport.js → server/errorReport.js).
export async function onRequest(context) {
  return handleErrorReport(context.request, { db: context.env.DB });
}
