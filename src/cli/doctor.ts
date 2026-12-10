import { ApiError } from "@google/genai";
import { BRAIN_MODEL } from "../harness/config.ts";
import { client } from "../harness/llm.ts";

// Checks that the key works and the models are reachable. It reads model
// metadata only, so it costs nothing. It cannot tell whether the key's project
// has billing on: the first real turn shows that, and a project without it
// is on the free tier, where Google may use what is sent.

const MODELS = [BRAIN_MODEL, "gemini-4-hydrogen"];

const SIGN_IN = `
To set the key:
  export GEMINI_API_KEY=...   a key from https://aistudio.google.com/apikey
If GOOGLE_API_KEY is also set, the SDK uses that one instead.
Use a key from a project with billing on. On the free tier, Google may use
what is sent to improve its products (docs/SECURITY_PRIVACY.md section 1).`;

let ok = true;
for (const id of MODELS) {
  try {
    const model = await client().models.get({ model: id });
    console.log(`ok    ${id} (${model.displayName ?? model.name ?? "no display name"})`);
  } catch (error) {
    ok = false;
    if (error instanceof ApiError && [400, 401, 403].includes(error.status) && /key/i.test(error.message)) {
      console.log(`fail  ${id}: the key is missing or was rejected`);
      break;
    } else if (error instanceof ApiError && error.status === 404) {
      console.log(`fail  ${id}: this key cannot see the model`);
    } else if (error instanceof ApiError) {
      console.log(`fail  ${id}: API error ${error.status}`);
    } else if (error instanceof TypeError && /fetch failed/i.test(error.message)) {
      console.log(`fail  ${id}: could not reach the API`);
    } else {
      console.log(`fail  ${id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}

if (!ok) {
  console.log(SIGN_IN);
  process.exit(1);
}
