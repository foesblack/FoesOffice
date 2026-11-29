import { NextResponse } from "next/server";
import { HttpError } from "./repo";

export async function handle<T>(fn: () => T | Promise<T>, status = 200): Promise<NextResponse> {
  try {
    const data = await fn();
    return NextResponse.json(data, { status });
  } catch (err) {
    if (err instanceof HttpError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error("[api]", err);
    return NextResponse.json({ error: "Terjadi galat di server." }, { status: 500 });
  }
}

export async function readJson(req: Request): Promise<Record<string, unknown>> {
  try {
    const body = await req.json();
    if (body && typeof body === "object" && !Array.isArray(body)) return body as Record<string, unknown>;
  } catch {
    /* jatuh ke galat di bawah */
  }
  throw new HttpError(400, "Body permintaan harus berupa objek JSON.");
}

export const str = (v: unknown): string => (typeof v === "string" ? v : "");
