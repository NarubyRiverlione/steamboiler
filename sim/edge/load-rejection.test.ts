import { describe, expect, test } from "vitest"
import { CstSimulation } from "../../src/context/const"
import { runChecked } from "../scenario-checks"
import { loadRejection, RejectionLoad, RejectionOpenAt } from "../scenarios/load-rejection"

const { SyncRPM, BreakerRPMMargin, MaxRPM } = CstSimulation.CstTurbine

describe("load-rejection", () => {
  const { samples } = runChecked(loadRejection)
  const before = samples.filter((s) => s.time < RejectionOpenAt)
  const after = samples.filter((s) => s.time >= RejectionOpenAt)
  const opened = after.findIndex((s) => !s.state.Turbine.unitAuxBreaker)

  // The MW controller holds the reference within a few tenths of a MW (measured 99.9 to 100.1 MW, #201); the grid holds the speed
  test("the plant carries the full load on the grid before the generator breaker opens, at 3000 rpm", () => {
    const last = before[before.length - 1].state.Turbine
    expect(Math.abs(last.electricOutput - RejectionLoad)).toBeLessThan(0.5)
    expect(Math.abs(last.rpm - SyncRPM)).toBeLessThanOrEqual(BreakerRPMMargin)
  })

  // With the unit aux breaker closed the hand open keeps Synchronised (house load operation); the first tick's rise opens
  // the unit aux breaker, which ends it in Hold at 3000 rpm (#135)
  test("the shaft is free from the first tick after the open: the unit aux breaker opens and Synchronised ends in Hold at 3000 rpm", () => {
    expect(after[1].state.Turbine.rpm).toBeGreaterThan(SyncRPM + BreakerRPMMargin)
    expect(after[1].state.Turbine.unitAuxBreaker).toBe(false)
    expect(after[1].state.Turbine.speedMode).toBe("hold")
    expect(after[1].state.Turbine.runUpPoint).toBe(SyncRPM)
  })

  test("goal: the speed leaves the window upwards and the unit aux breaker opens", () => {
    expect(opened).toBeGreaterThan(0)
    expect(after[opened - 1].state.Turbine.rpm).toBeLessThan(SyncRPM + BreakerRPMMargin)
    expect(after[opened].state.Turbine.rpm).toBeGreaterThan(SyncRPM + BreakerRPMMargin)
  })

  test("goal: the bus is dead and the pumps stop", () => {
    const last = after[after.length - 1].state
    expect(last.gridSupplyBreaker).toBe(false)
    expect(last.Turbine.generatorBreaker).toBe(false)
    expect(last.Turbine.unitAuxBreaker).toBe(false)
    expect(last.auxiliaryLoad).toBe(0)
    expect(last.Condenser.returnRate).toBe(0)
  })

  test("goal: the overspeed trip does not act (the peak stays under the limit); the turbine trips on the vacuum limit", () => {
    expect(Math.max(...after.map((s) => s.state.Turbine.rpm))).toBeLessThan(MaxRPM)
    expect(after[after.length - 1].state.Turbine.turbineTripped).toBe(true)
  })
})
