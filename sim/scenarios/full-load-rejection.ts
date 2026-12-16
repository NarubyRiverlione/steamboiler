import { Scenario } from "../scenario"
import { turbineLoad } from "./turbine-load"

// Seconds after the start at which the generator breaker opens: the load has held 125 MW since about 1750 s
export const FullRejectionAt = 2500

// Edge (#201, ADR 0027, ADR 0040): a full-load rejection. From the `turbine-load` run at 125 MW, the most the plant carries at
// the pressure target, the operator opens the generator breaker by hand with the grid supply feeding the bus (the unit aux
// breaker open). Synchronised ends in Hold at 3000 rpm and the shaft is free from the next tick: the speed rises, Hold shuts
// the valve and pulls it back. Nothing else is touched: no bypass (a fully open bypass would dump 200 kg/s into the condenser
// and trip the turbine on the vacuum limit), so the relief valve takes the steam the turbine no longer does.
export const fullLoadRejection: Scenario = {
  name: "full-load-rejection",
  description: "From the turbine-sync snapshot: load to 125 MW, then at 2500 s the generator breaker opens by hand; Hold catches the speed below the overspeed limit",
  duration: FullRejectionAt + 300,
  sampleEvery: 0.1,
  initial: turbineLoad.initial,
  actions: [...turbineLoad.actions, { at: FullRejectionAt, action: { type: "TOGGLE_GENERATOR_BREAKER" } }],
  operator: turbineLoad.operator,
}
