// The entry point of the hosted function. The key comes from the host's settings.
import type { IncomingMessage, ServerResponse } from "node:http";
import { answer } from "./api.ts";

export default (req: IncomingMessage, res: ServerResponse) => answer(req, res, { key: process.env.GEMINI_API_KEY?.trim() || undefined, hosted: true });
