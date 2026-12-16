import { describe, expect, test } from "vitest"
import { runChecked } from "../scenario-checks"
import { FirstStep, FirstStepAt, gridDemandStep, SecondStepAt } from "../scenarios/grid-demand-step"

describe("grid-demand-step", () => {
  const { samples } = runChecked(gridDemandStep)
  const first = samples.filter((s) => s.time >= FirstStepAt && s.time < SecondStepAt)
  const second = samples.filter((s) => s.time >= SecondStepAt)

  test("the first step falls inside the spare: the frequency dips, then the secondary control restores 50 Hz before the second step", () => {
    expect(Math.min(...first.map((s) => s.state.Grid.frequency))).toBeLessThan(49.9)
    expect(Math.abs(first[first.length - 1].state.Grid.frequency - 50)).toBeLessThan(0.01)
    expect(first[first.length - 1].state.Grid.restOfGrid).toBeGreaterThan(878 + FirstStep - 5)
  })

  test("goal: the second step goes past the spare: the rest of the grid sits at its ceiling and the frequency settles low", () => {
    const last = second[second.length - 1].state
    expect(last.Grid.restOfGrid).toBeGreaterThan(1000)
    expect(last.Grid.frequency).toBeLessThan(49)
    expect(Math.abs(last.Grid.rocof)).toBeLessThan(0.01)
  })
})
