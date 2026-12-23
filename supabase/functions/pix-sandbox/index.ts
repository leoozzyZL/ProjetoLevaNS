import { handler } from "./handler.mjs";
Deno.serve(handler(Deno.env.toObject()));
