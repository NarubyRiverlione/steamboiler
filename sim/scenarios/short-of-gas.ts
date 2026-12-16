import PowerPlantAction from "../../src/context/PowerPlantActions"
import PowerPlantState from "../../src/context/PowerPlantState"
import { Scenario } from "../scenario"
import { setGasCommand } from "./gas"
import { turbineLoad } from "./turbine-load"

// Seconds after the start at which the gas goes: the load has held 125 MW since about 2000 s
export const GasLostAt = 2500

// Edge (#202, ADR 0027, ADR 0026): short of gas under load. From the `turbine-load` run at 125 MW the knob goes fully down and
// stays there (the operator's gas hold is taken away). The MW controller opens the turbine valve fully to hold the load, the
// pressure slides to the 10 bar minimum, the main steam valve closes and trips the turbine, and the sequential stage of the
// reverse power relay opens the breaker after 3 s; the shaft coasts down with no steam.
export const shortOfGas: Scenario = {
  name: "short-of-gas",
  description: "From the turbine-sync snapshot: load to 125 MW, then at 2500 s the gas off; the valve opens fully, the 10 bar closure, reverse power opens the breaker",
  duration: GasLostAt + 600,
  sampleEvery: 0.1,
  initial: turbineLoad.initial,
  actions: [...turbineLoad.actions, { at: GasLostAt, action: setGasCommand(-1) }],
  operator: (state: PowerPlantState, time: number): PowerPlantAction[] =>
    (turbineLoad.operator?.(state, time) ?? []).filter((a) => time < GasLostAt || a.type !== "SET_GAS_RATE"),
}
