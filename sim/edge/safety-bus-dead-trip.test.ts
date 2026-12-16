import { describe, expect, test } from "vitest"
import { isSafetyBusLive, isVitalBusLive } from "../../src/context/SafetyBus"
import { runChecked } from "../scenario-checks"
import { OilPumpStopAt, safetyBusDeadTrip } from "../scenarios/safety-bus-dead-trip"

describe("safety-bus-dead-trip (#202, ADR 0055)", () => {
  const { samples } = runChecked(safetyBusDeadTrip)
  const tripped: number = samples.findIndex((s) => s.state.Turbine.turbineTripped)
  const last = samples[samples.length - 1].state

  test("the Safety bus is dead and the Vital bus lives on, so the simulation goes on", () => {
    expect(isSafetyBusLive(last)).toBe(false)
    expect(isVitalBusLive(last)).toBe(true)
    expect(last.simulationEnded).toBe(false)
  })

  test("the turbine trips on low lube oil after the pump stops", () => {
    expect(tripped).toBeGreaterThan(0)
    expect(samples[tripped].time).toBeGreaterThan(OilPumpStopAt)
  })

  test("with no control power the relay cannot open the breaker: the generator motors to the end", () => {
    expect(last.Turbine.generatorBreaker).toBe(true)
    expect(last.Turbine.reversePowerTripped).toBe(false)
    expect(last.Turbine.electricOutput).toBeLessThan(-4)
    expect(samples[samples.length - 1].time - samples[tripped].time).toBeGreaterThan(30)
  })
})
