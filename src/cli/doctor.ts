import Anthropic from "@anthropic-ai/sdk";
import { BRAIN_MODEL } from "../harness/config.ts";
import { client } from "../harness/llm.ts";

// Checks that credentials work and the models are reachable. It reads model
// metadata only, so it costs nothing. It cannot tell whether the account has
// credit: the first real turn shows that.

const MODELS = [BRAIN_MODEL, "claude-sonnet-5-5"];

const SIGN_IN = `
To sign in, either:
  ant auth login                 browser sign-in to a Claude Console account
                                 (install first with: brew install anthropics/tap/ant)
  export ANTHROPIC_API_KEY=...   a key from https://platform.claude.com/settings/keys
The Console is a separate account from claude.ai, with its own billing.`;

let ok = true;
for (const id of MODELS) {
  try {
    const model = await client().models.retrieve(id);
    console.log(`ok    ${model.id} (${model.display_name})`);
  } catch (error) {
    ok = false;
    if (error instanceof Anthropic.AuthenticationError) {
      console.log(`fail  ${id}: the credentials were rejected`);
    } else if (error instanceof Anthropic.NotFoundError) {
      console.log(`fail  ${id}: this account cannot see the model`);
    } else if (error instanceof Anthropic.APIConnectionError) {
      console.log(`fail  ${id}: could not reach the API`);
    } else if (error instanceof Anthropic.APIError) {
      console.log(`fail  ${id}: API error ${error.status}`);
    } else {
      // No request was sent: the SDK found no credentials to send it with.
      console.log(`fail  no credentials found (${error instanceof Error ? error.message : String(error)})`);
      break;
    }
  }
}

if (!ok) {
  console.log(SIGN_IN);
  process.exit(1);
}
