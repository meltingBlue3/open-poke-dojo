import type { MatchState } from "../state/model.js";
import { FlowMutation } from "./l0/flow.js";
export { instanceId, manifest, initial } from "./l0/core.js";

// The sole mutation entry point for lifecycle, interpreter and invariant clients.
export class Mutation extends FlowMutation {
  constructor(s: MatchState) {
    super(s);
  }
}
