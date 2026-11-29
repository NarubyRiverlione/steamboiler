import PowerPlantAction from "../../src/context/PowerPlantActions"
import PowerPlantState from "../../src/context/PowerPlantState"
import { Scenario } from "../scenario"
import { turbineLoad } from "./turbine-load"

// Seconds after the start at which the cooling water is lost: the load has held 125 MW since about 2000 s
export const CoolingLostAt = 2500

const coolingShut: PowerPlantAction = {
  type: "SET_RECIRCULATION_PUMP_VALVE_POSITION",
  payload: { recirculationPumpValvePosition: -1 }, // a delta: fully shut
}

// Edge (#202, ADR 0027, ADR 0003): a vacuum trip under load. From the `turbine-load` run at 125 MW the cooling water valve
// shuts: the shell loses its vacuum at once and the turbine trips on the vacuum limit. The breaker stays closed and the
// speed held, the output goes negative, and the sequential stage of the reverse power relay opens the breaker after 3 s;
// the shaft then coasts down from 3000 rpm with no steam, never past it. The operator's holds keep running, but nobody
// touches the cooling water again.
export const vacuumTripLoad: Scenario = {
  name: "vacuum-trip-load",
  description: "From the turbine-sync snapshot: load to 125 MW, then at 2500 s the cooling water shuts; the vacuum trip, reverse power opens the breaker after 3 s",
  duration: CoolingLostAt + 120,
  sampleEvery: 0.1,
  initial: turbineLoad.initial,
  actions: [...turbineLoad.actions, { at: CoolingLostAt, action: coolingShut }],
  operator: (state: PowerPlantState, time: number): PowerPlantAction[] =>
    (turbineLoad.operator?.(state, time) ?? []).filter((a) => time < CoolingLostAt || a.type !== "SET_RECIRCULATION_PUMP_VALVE_POSITION"),
}
