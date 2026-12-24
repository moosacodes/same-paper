// The entry point of the hosted function. The key comes from the host's settings.
import type { IncomingMessage, ServerResponse } from "node:http";
import { answer } from "./api.ts";
import { Quota, sharedStore } from "./quota.ts";
import { MODELS } from "./reader.ts";

// The host's cache is only reachable while a request is being answered, so the count is made with the first one.
let quota: Quota | undefined;
export default (req: IncomingMessage, res: ServerResponse) => answer(req, res, {
  key: process.env.GEMINI_API_KEY?.trim() || undefined, hosted: true,
  quota: quota ??= new Quota(MODELS, sharedStore() && { get: (k) => sharedStore()!.get(k), set: (k, v, o) => sharedStore()!.set(k, v, o) }),
});
