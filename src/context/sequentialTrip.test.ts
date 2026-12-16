import { describe, expect, test } from "vitest"
import turbineSync from "../../sim/snapshots/turbine-sync.json"
import { CstSimulation } from "./const"
import { runTicks as runBatch } from "./PowerPlantBatch"
import PowerPlantState from "./PowerPlantState"
import PowerPlantTick from "./PowerPlantTick"
import { validatedState } from "./startPresets"
import { ALARMS } from "../navigation/alarms"

const { CstBoiler, CstCondenser, CstTurbine, DeltaTime } = CstSimulation

// The settled sync: on the grid at no load, the valve just open
const synced = (): PowerPlantState => validatedState("turbine-sync", turbineSync)
const ticksIn = (seconds: number): number => Math.round(seconds / DeltaTime)
const runTicks = (state: PowerPlantState, count: number): PowerPlantState => runBatch(state, count).state

// Every turbine trip cause, applied to the synced plant at the start of a tick
const tripCauses: Record<string, (s: PowerPlantState) => PowerPlantState> = {
  vacuum: (s) => ({ ...s, Condenser: { ...s.Condenser, pressure: CstCondenser.VacuumLimit + 10 } }),
  "low lube oil": (s) => ({ ...s, Oil: { pumpRunning: false, headerPressure: 0 } }),
  "boiler high-high": (s) => ({ ...s, Boiler: { ...s.Boiler, waterVolume: CstBoiler.TotalVolume * CstBoiler.HighHighLevel } }),
  "low-pressure closure": (s) => ({ ...s, Boiler: { ...s.Boiler, pressure: CstTurbine.MainSteamValveMinimumPressure - 1 } }),
}

describe("the sequential trip (#202, ADR 0027)", () => {
  for (const [cause, trip] of Object.entries(tripCauses)) {
    test(`a ${cause} trip shuts the valve, motors, and the sequential stage opens the breaker after 3 s with no overspeed`, () => {
      const tripped: PowerPlantState = PowerPlantTick(trip(synced()))
      expect(tripped.Turbine.turbineTripped).toBe(true)
      expect(tripped.Turbine.generatorBreaker).toBe(true)

      const motoring: PowerPlantState = runTicks(tripped, ticksIn(2.8))
      expect(motoring.Turbine.generatorBreaker).toBe(true)
      // the grid sets the speed, and the 5 MW the plant now draws pulls the frequency down a little (#209)
      expect(Math.abs(motoring.Turbine.rpm - CstTurbine.SyncRPM)).toBeLessThan(10)
      expect(motoring.Turbine.electricOutput).toBeLessThan(-4)

      // The steam flow follows the valve a tick later, so the pickup can start a tick or two after the trip
      const opened: PowerPlantState = runTicks(motoring, ticksIn(0.5))
      expect(opened.Turbine.generatorBreaker).toBe(false)
      expect(opened.Turbine.reversePowerTripped).toBe(true)
      const coasting: PowerPlantState = runTicks(opened, ticksIn(5))
      expect(coasting.Turbine.rpm).toBeLessThan(CstTurbine.SyncRPM)
    })
  }

  test("the REVERSE POWER tile lights when the relay opens the breaker", () => {
    const tile = ALARMS.find((a) => a.id === "reversePower")
    expect(tile?.part).toBe("generation")
    expect(tile?.severity).toBe("error")
    const opened: PowerPlantState = runTicks(PowerPlantTick(tripCauses.vacuum(synced())), ticksIn(3.5))
    expect(tile?.active(opened)).toBe(true)
    expect(tile?.active(synced())).toBe(false)
  })

  test("with the Safety bus dead the breaker stays closed and the generator motors", () => {
    const deadSafety = (s: PowerPlantState): PowerPlantState => ({ ...s, safetyFeedBreaker: false, upsCharge: 0 })
    const after: PowerPlantState = runTicks(PowerPlantTick(deadSafety(tripCauses.vacuum(synced()))), ticksIn(30))
    expect(after.Turbine.generatorBreaker).toBe(true)
    expect(after.Turbine.electricOutput).toBeLessThan(-4)
  })
})
