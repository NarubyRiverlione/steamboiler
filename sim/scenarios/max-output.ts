import PowerPlantAction from "../../src/context/PowerPlantActions"
import { CstSimulation } from "../../src/context/const"
import { Scenario } from "../scenario"
import { loadSnapshot } from "../snapshot"
import { holdLoop } from "./loop-operator"
import { PressureHoldSettings } from "./pressure-hold"

const setLoad: PowerPlantAction = {
  type: "SET_LOAD_SETPOINT",
  payload: { loadSetpoint: CstSimulation.CstTurbine.LoadSetpointLimit },
}
const bypassShut: PowerPlantAction = {
  type: "ADJUST_STEAM_BYPASS_VALVE",
  payload: { bypassValvePosition: -1 },
}

// From the settled sync: the bypass shuts (the action is a delta) and the setpoint goes to its limit, above anything the
// steam can carry, so the load reference climbs at the load rate past rated output. The gas is the limit (#74): full gas is
// reached at about 147 MW; the MW controller keeps opening the valve until it is fully open (about 162 MW, off the stored
// heat), then the pressure slides to about 115 bar, where full gas carries about 144 MW. The grid holds the speed, so the
// breaker stays closed (#201, ADR 0027); with no pressure limiter nothing stops the slide but the steam balance.
export const maxOutput: Scenario = {
  name: "max-output",
  description:
    "From the turbine-sync snapshot: load past rated until the turbine valve is fully open and the pressure slides to where full gas carries the output",
  duration: 3000,
  sampleEvery: 1,
  initial: loadSnapshot("turbine-sync"),
  actions: [
    { at: 0, action: bypassShut },
    { at: 0, action: setLoad },
  ],
  operator: (state, time) => holdLoop(state, time, true, PressureHoldSettings.LoadGasCeiling),
}
