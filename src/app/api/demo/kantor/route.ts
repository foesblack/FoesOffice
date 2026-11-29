import { runOfficeDemo } from "@/lib/demoScenario";
import { handle } from "@/lib/http";

/** Menjalankan skenario "Mode Demo" Kantor Virtual. Tidak butuh kredensial. */
export function POST() {
  return handle(() => runOfficeDemo(), 201);
}
