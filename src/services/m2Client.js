/**
 * Switchable M2 API client boundary.
 *
 * - Default mode is `real` (`realM2Client` in `api.js`).
 * - Set `VITE_M2_API_MODE=mock` in local dev to exercise the M2 OpenAPI v0.1
 *   contract against `m2MockAdapter.js` before backend B-05/B-06 deploys.
 * - Live API errors NEVER fall back to the mock adapter.
 */

import { realM2Client } from "./api.js";
import {
  M2_OPENAPI_IDS,
  createM2MockClient,
  createOpenApiExampleSeed,
} from "./m2MockAdapter.js";

function isMockModeEnv() {
  try {
    return import.meta?.env?.VITE_M2_API_MODE === "mock";
  } catch {
    return false;
  }
}

let activeClient = null;

export function getM2Client() {
  if (activeClient) return activeClient;
  if (isMockModeEnv()) {
    activeClient = createM2MockClient({
      initialConversations: {
        [M2_OPENAPI_IDS.CONVERSATION_ID]: createOpenApiExampleSeed(),
      },
    });
    return activeClient;
  }
  return realM2Client;
}

export function setM2ClientForTest(client) {
  activeClient = client || null;
}
