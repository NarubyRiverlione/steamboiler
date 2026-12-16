import PowerPlantAction from "../../src/context/PowerPlantActions"
import { Scenario } from "../scenario"
import { loadSnapshot } from "../snapshot"
import { setGasCommand } from "./gas"

const gasOff: PowerPlantAction = setGasCommand(-1)
const bypassFullyOpen: PowerPlantAction = {
  type: "ADJUST_STEAM_BYPASS_VALVE",
  payload: { bypassValvePosition: 1 },
}

// The cooling water fully open: the full bypass flow is more than the exchanger takes at the cooling water the plant
// holds at 125 MW, and without it the condenser would lose its vacuum at once (ADR 0035)
const coolingFullyOpen: PowerPlantAction = {
  type: "SET_RECIRCULATION_PUMP_VALVE_POSITION",
  payload: { recirculationPumpValvePosition: 1 },
}

// From the turbine held at 3000 rpm with the generator breaker open: gas off and the bypass fully open, so the steam draw
// takes the boiler down to the main steam valve's minimum pressure with the turbine valve still open. Nobody acts after
// that (ADR 0026). Off the grid, so the closure is the only trip: synchronised, the MW controller lags this fast fall and
// the reverse power backup stage trips the turbine first, at about 18 bar (#202); `short-of-gas` has the closure on the grid.
export const lowPressureClose: Scenario = {
  name: "low-pressure-close",
  description:
    "From the turbine-runup snapshot (Hold at 3000 rpm, breaker open), knob turned fully down, bypass and cooling water fully open: at 10 bar the main steam valve closes, the turbine trips and no steam leaves after that",
  duration: 1800,
  sampleEvery: 1,
  initial: loadSnapshot("turbine-runup"),
  actions: [
    { at: 0, action: gasOff },
    { at: 0, action: bypassFullyOpen },
    { at: 0, action: coolingFullyOpen },
  ],
}
