import { createGateway } from "ai";
import { defineAgent, defineDynamic } from "eve";

import { parseGatewayApiKey } from "./gateway-key";

const MODEL_ID = "openai/gpt-5.1-instant";

/**
 * Runtime config for this app's agent. Identity comes from package.json
 * `name`; tools are discovered from `agent/tools/*.ts`
 * (filename = tool name); the system prompt is `agent/instructions.md`.
 *
 * BYO-key: when the channel verifier (agent/channels/eve.ts) admitted a
 * bearer token, the dynamic model resolver builds a per-session gateway
 * model with the caller's own AI Gateway key. Otherwise the bare model id
 * routes through the server's AI_GATEWAY_API_KEY (or Vercel OIDC).
 */
export default defineAgent({
  model: defineDynamic((ctx) => {
    // Keep the dynamic resolver usable when the build cannot fetch the gateway catalog.
    const modelContextWindowTokens = 128_000;
    const auth = ctx.session.auth.current ?? ctx.session.auth.initiator;
    const gatewayApiKey = parseGatewayApiKey(auth?.attributes["gatewayApiKey"]);
    if (gatewayApiKey === null) {
      // fall back to the server-credentialed model
      return { model: MODEL_ID, modelContextWindowTokens };
    }
    return { model: createGateway({ apiKey: gatewayApiKey })(MODEL_ID), modelContextWindowTokens };
  }),
  // eve 0.27 removed `limits.maxSubagentDepth`: the built-in `agent` tool is
  // root-only, so a delegated child session can no longer delegate again.
  // The instructions forbid delegation outright: a delegated child's tool
  // results stream on the child session, so they would never reach the UI.
});
