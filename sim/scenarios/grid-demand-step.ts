import PowerPlantAction from "../../src/context/PowerPlantActions"
import { CstGrid } from "../../src/context/const"
import { Scenario } from "../scenario"
import { loadSnapshot } from "../snapshot"
import { holdLoop } from "./loop-operator"
import { PressureHoldSettings } from "./pressure-hold"
import { LoadTarget } from "./turbine-load"

const bypassShut: PowerPlantAction = { type: "ADJUST_STEAM_BYPASS_VALVE", payload: { bypassValvePosition: -1 } }
const demandAt = (mw: number): PowerPlantAction => ({ type: "GRID_DEMAND_STEP", payload: { townDemand: mw } })

export const FirstStepAt = 2400 // s: the plant has carried its load for about 12 minutes
export const FirstStep = 60 // MW: inside the spare capacity (the ceiling less the plant, 875 + 125 MW)
export const SecondStepAt = 3000 // s: the secondary control has restored 50 Hz
export const SecondStep = 100 // MW: with the first, 160 MW against a spare of about 125 MW (the plant carries 125 MW)

// Edge (#209, ADR 0046 M3): the town demand steps up with the plant on the grid at 125 MW (a scripted step, GRID_DEMAND_STEP). The first step is
// inside the spare capacity: the primary response holds the frequency, then the secondary control restores 50 Hz. The second goes past it:
// the rest of the grid is at its ceiling, nothing is left to bring the frequency back and it settles low (#212 sheds load there).
export const gridDemandStep: Scenario = {
  name: "grid-demand-step",
  description: "From the turbine-sync snapshot: load to 125 MW, then the town demand steps up 60 MW at 2400 s (inside the spare) and 100 MW more at 3000 s (past it)",
  duration: 4200,
  sampleEvery: 1,
  initial: loadSnapshot("turbine-sync"),
  actions: [
    { at: 0, action: bypassShut },
    { at: 0, action: { type: "SET_LOAD_SETPOINT", payload: { loadSetpoint: LoadTarget } } },
    { at: FirstStepAt, action: demandAt(CstGrid.TownDemand + FirstStep) },
    { at: SecondStepAt, action: demandAt(CstGrid.TownDemand + FirstStep + SecondStep) },
  ],
  operator: (state, time) => holdLoop(state, time, true, PressureHoldSettings.LoadGasCeiling),
}
