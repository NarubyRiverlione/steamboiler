import PowerPlantAction from "../../src/context/PowerPlantActions"
import PowerPlantState from "../../src/context/PowerPlantState"
import { autoSyncRefusal } from "../../src/utils/turbineCalculations"
import { Scenario } from "../scenario"
import { loadSnapshot } from "../snapshot"
import { holdLoop } from "./loop-operator"

// From the settled run-up (the `turbine-runup` snapshot: Hold at 3000 rpm, breaker open) to a closed generator breaker:
// the operator turns the auto-sync switch on (#203), which aims the speed at 3003 rpm and closes the breaker itself in the
// slip window, then turns itself off. The loop operator's holds keep running.
const turnOnAutoSync = ({ Turbine }: PowerPlantState): PowerPlantAction[] =>
  !Turbine.autoSync && !autoSyncRefusal(Turbine) ? [{ type: "SET_AUTO_SYNC", payload: { on: true } }] : []

export function syncOperator(state: PowerPlantState, time: number): PowerPlantAction[] {
  return [...holdLoop(state, time), ...turnOnAutoSync(state)]
}

export const turbineSync: Scenario = {
  name: "turbine-sync",
  description: "From the turbine-runup snapshot (Hold at 3000 rpm): the auto-sync closes the generator breaker",
  duration: 1200,
  sampleEvery: 10,
  initial: loadSnapshot("turbine-runup"),
  actions: [],
  operator: syncOperator,
}
