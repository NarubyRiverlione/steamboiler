import PowerPlantAction from "../../src/context/PowerPlantActions"
import PowerPlantState from "../../src/context/PowerPlantState"
import { Scenario } from "../scenario"
import { loadSnapshot } from "../snapshot"
import { holdLoop } from "./loop-operator"

// Seconds after the start at which the lube oil pump stops: the header decays through the trip limit
export const OilPumpStopAt = 10

// Edge (#202, ADR 0055, #193): a turbine trip with no control power. The UPS is flat and the Vital→Safety breaker opened, so the
// Safety bus is dead while the Vital bus lives on (the simulation goes on). The lube oil pump stops and the turbine trips,
// but the reverse power relay has no power to open the generator breaker: the breaker stays closed and the generator motors.
export const safetyBusDeadTrip: Scenario = {
  name: "safety-bus-dead-trip",
  description: "From the turbine-sync snapshot with the UPS flat and the Safety bus dead: the oil trip; the breaker stays closed and the generator motors",
  duration: 120,
  sampleEvery: 0.1,
  initial: { ...loadSnapshot("turbine-sync"), upsCharge: 0 },
  actions: [
    { at: 0, action: { type: "OPEN_SAFETY_FEED_BREAKER" } },
    { at: OilPumpStopAt, action: { type: "SET_OIL_PUMP", payload: { pumpRunning: false } } },
  ],
  operator: (state: PowerPlantState, time: number): PowerPlantAction[] => holdLoop(state, time),
}
