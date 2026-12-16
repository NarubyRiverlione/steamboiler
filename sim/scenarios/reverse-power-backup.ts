import PowerPlantAction from "../../src/context/PowerPlantActions"
import PowerPlantState from "../../src/context/PowerPlantState"
import { Scenario } from "../scenario"
import { loadSnapshot } from "../snapshot"
import { holdLoop } from "./loop-operator"

// Seconds after the start at which the operator shuts the main steam valve
export const ValveShutAt = 10

// Edge (#202, ADR 0027): motoring with no turbine trip. From the settled sync the operator shuts the main steam valve by
// hand: nothing trips the turbine, the generator motors at the full motoring power, and only the backup stage of the
// reverse power relay acts, after 20 s: it trips the turbine (reverse power as the cause) and opens the breaker.
export const reversePowerBackup: Scenario = {
  name: "reverse-power-backup",
  description: "From the turbine-sync snapshot: the main steam valve shut by hand; the backup stage trips the turbine and opens the breaker after 20 s",
  duration: 120,
  sampleEvery: 0.1,
  initial: loadSnapshot("turbine-sync"),
  actions: [{ at: ValveShutAt, action: { type: "TOGGLE_MAIN_STEAM_VALVE" } }],
  operator: (state: PowerPlantState, time: number): PowerPlantAction[] => holdLoop(state, time),
}
