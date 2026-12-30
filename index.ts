import type { Context } from "whalelife";
import { CalendarStore } from "./lib/model.ts";
import { registerTools } from "./lib/tools.ts";
import { registerWeb } from "./lib/web.ts";

export async function apply(ctx: Context): Promise<void> {
  const store = new CalendarStore({ load: () => ctx.config.read<unknown>("calendar.json").catch(() => ({})), save: (d) => ctx.config.save("calendar.json", d) });
  registerTools(ctx, store);
  registerWeb(ctx, store);
  ctx.logger.info("日历桥已启用", { storage: "data/calendar.json" });
}