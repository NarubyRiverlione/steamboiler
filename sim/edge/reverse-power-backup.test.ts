import { describe, expect, test } from "vitest"
import { runChecked } from "../scenario-checks"
import { reversePowerBackup, ValveShutAt } from "../scenarios/reverse-power-backup"

describe("reverse-power-backup (#202)", () => {
  const { samples } = runChecked(reversePowerBackup)
  const opened: number = samples.findIndex((s) => !s.state.Turbine.generatorBreaker)

  test("with the main steam valve shut nothing trips the turbine: the generator motors with the breaker closed", () => {
    const motoring = samples.filter((s) => s.time > ValveShutAt + 1 && s.time < ValveShutAt + 19)
    for (const { state } of motoring) {
      expect(state.Turbine.turbineTripped).toBe(false)
      expect(state.Turbine.generatorBreaker).toBe(true)
      expect(state.Turbine.electricOutput).toBeLessThan(-4)
    }
  })

  test("the backup stage trips the turbine and opens the breaker about 20 s after the valve shut", () => {
    const delay: number = samples[opened].time - ValveShutAt
    expect(delay).toBeGreaterThanOrEqual(20)
    expect(delay).toBeLessThan(20.5)
    const { Turbine } = samples[opened].state
    expect(Turbine.turbineTripped).toBe(true)
    expect(Turbine.reversePowerTripped).toBe(true)
    expect(Turbine.turbineValvePosition).toBe(0)
    expect(Turbine.loadSetpoint).toBe(0)
  })
})
