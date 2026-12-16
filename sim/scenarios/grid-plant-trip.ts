import PowerPlantAction from "../../src/context/PowerPlantActions"
import { Scenario } from "../scenario"
import { loadSnapshot } from "../snapshot"
import { holdLoop } from "./loop-operator"
import { PressureHoldSettings } from "./pressure-hold"
import { LoadTarget } from "./turbine-load"

const bypassShut: PowerPlantAction = { type: "ADJUST_STEAM_BYPASS_VALVE", payload: { bypassValvePosition: -1 } }

export const TripAt = 2400 // s: the load (125 MW at 3 % of rated per minute) has been reached for about 12 minutes and the grid has settled

// Edge (#209, ADR 0046 M3, ADR 0027): as turbine-load, then the generator breaker opens at full load, a plant trip seen from the grid. The
// rest of the grid (droop, then the secondary control) answers from a ceiling of 1000 MW with about 125 MW spare; the frequency moves.
// The report: RoCoF, nadir, steady frequency and the time back inside the standard range (docs/plant/turbine.md, design-basis.md).
export const gridPlantTrip: Scenario = {
  name: "grid-plant-trip",
  description: "From the turbine-sync snapshot: load to 125 MW, then the generator breaker opens at 2400 s; the rest of the grid answers, the frequency falls and returns",
  duration: 3600,
  sampleEvery: 1,
  initial: loadSnapshot("turbine-sync"),
  actions: [
    { at: 0, action: bypassShut },
    { at: 0, action: { type: "SET_LOAD_SETPOINT", payload: { loadSetpoint: LoadTarget } } },
    { at: TripAt, action: { type: "TOGGLE_GENERATOR_BREAKER" } },
  ],
  operator: (state, time) => holdLoop(state, time, true, PressureHoldSettings.LoadGasCeiling),
}
