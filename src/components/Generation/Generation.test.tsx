import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import type { ContextType } from "react"
import { PowerPlantContext } from "../../context/PowerPlantContext"
import { makeInitialState } from "../../context/PowerPlantReducer"
import type PowerPlantState from "../../context/PowerPlantState"
import Generation from "./Generation"

type Ctx = ContextType<typeof PowerPlantContext>

function renderGeneration(patch: Partial<PowerPlantState["Turbine"]> = {}, top: Partial<PowerPlantState> = {}) {
  const state: PowerPlantState = { ...makeInitialState(), ...top }
  state.Turbine = { ...state.Turbine, ...patch }
  const fns = { toggleGeneratorBreaker: vi.fn(), toggleAutoSync: vi.fn(), setLoadSetpoint: vi.fn() }
  const value = { state, dispatch: vi.fn(), ...fns } as unknown as Ctx
  const { container } = render(
    <PowerPlantContext.Provider value={value}>
      <Generation />
    </PowerPlantContext.Provider>,
  )
  return { ...fns, container }
}

describe("Generation page", () => {
  it("shows the speed beside the breaker, the load knob and the status readouts", () => {
    renderGeneration({ rpm: 2999.6, loadSetpoint: 80, electricOutput: 42.34, generatorBreaker: true })
    expect(screen.getByRole("heading", { name: "Generation" })).toBeTruthy()
    expect(screen.getByLabelText("Turbine speed").textContent).toBe("3000 RPM")
    expect(screen.getByRole("slider", { name: "Load setpoint knob" }).getAttribute("aria-valuenow")).toBe(
      "80",
    )
    expect(screen.getByLabelText("Generator load").textContent).toBe("42.3 MW")
    expect(screen.getByLabelText("Load setpoint").textContent).toBe("80.0 MW")
    expect(screen.getByLabelText("Breaker").textContent).toBe("CLOSED")
  })

  it("shows the load dial with the actual load and the setpoint, and no MOCKUP note", () => {
    renderGeneration({ loadSetpoint: 100, electricOutput: 60, generatorBreaker: true })
    const dial: HTMLElement = screen.getByRole("meter", { name: "Generator load dial" })
    expect(dial.getAttribute("aria-valuenow")).toBe("60")
    expect(dial.getAttribute("aria-valuemax")).toBe("200")
    expect(dial.getAttribute("aria-valuetext")).toBe("60 MW, setpoint 100 MW")
    expect(dial.querySelector("path[data-tone='warn']")).not.toBeNull()
    expect(screen.queryByText("MOCKUP")).toBeNull()
  })

  it("turns the load setpoint with the arrow keys, Home and End, within 0 to the limit", () => {
    const fns = renderGeneration({ generatorBreaker: true, loadSetpoint: 100 })
    const knob: HTMLElement = screen.getByRole("slider", { name: "Load setpoint knob" })
    fireEvent.keyDown(knob, { key: "ArrowUp" })
    expect(fns.setLoadSetpoint).toHaveBeenLastCalledWith(105)
    fireEvent.keyDown(knob, { key: "ArrowDown" })
    expect(fns.setLoadSetpoint).toHaveBeenLastCalledWith(95)
    fireEvent.keyDown(knob, { key: "End" })
    expect(fns.setLoadSetpoint).toHaveBeenLastCalledWith(200)
    fireEvent.keyDown(knob, { key: "Home" })
    expect(fns.setLoadSetpoint).toHaveBeenLastCalledWith(0)
  })

  it("clamps the knob at the ends", () => {
    const fns = renderGeneration({ generatorBreaker: true, loadSetpoint: 198 })
    fireEvent.keyDown(screen.getByRole("slider", { name: "Load setpoint knob" }), { key: "ArrowUp" })
    expect(fns.setLoadSetpoint).toHaveBeenLastCalledWith(200)
  })

  it("turns the load setpoint with the wheel", () => {
    const fns = renderGeneration({ generatorBreaker: true, loadSetpoint: 100 })
    fireEvent.wheel(screen.getByRole("slider", { name: "Load setpoint knob" }), { deltaY: -100 })
    expect(fns.setLoadSetpoint).toHaveBeenLastCalledWith(105)
  })

  it("turns the load setpoint with a drag, in whole MW", () => {
    const fns = renderGeneration({ generatorBreaker: true, loadSetpoint: 100 })
    const knob: HTMLElement = screen.getByRole("slider", { name: "Load setpoint knob" })
    Object.assign(knob, { setPointerCapture: vi.fn() })
    fireEvent.pointerDown(knob, { clientX: 100, pointerId: 1 })
    fireEvent.pointerMove(knob, { clientX: 140, pointerId: 1 })
    const value: number = fns.setLoadSetpoint.mock.lastCall?.[0] as number
    expect(value).toBeGreaterThan(100)
    expect(Number.isInteger(value)).toBe(true)
  })

  it("leaves the knob inert with the breaker open", () => {
    const fns = renderGeneration({ generatorBreaker: false })
    const knob: HTMLElement = screen.getByRole("meter", { name: "Load setpoint knob" })
    fireEvent.keyDown(knob, { key: "ArrowUp" })
    fireEvent.wheel(knob, { deltaY: -100 })
    expect(fns.setLoadSetpoint).not.toHaveBeenCalled()
    expect(screen.queryByRole("slider", { name: "Load setpoint knob" })).toBeNull()
  })

  it("has no message line, whatever the breaker and the speed (ADR 0054)", () => {
    const cases: readonly Partial<PowerPlantState["Turbine"]>[] = [
      { rpm: 2500, generatorBreaker: false },
      { rpm: 3000, generatorBreaker: false },
      { rpm: 2500, generatorBreaker: true },
      { rpm: 3000, generatorBreaker: true },
    ]
    for (const patch of cases) {
      const { container } = renderGeneration(patch)
      expect(container.querySelector(".board-lcd-msg")).toBeNull()
      cleanup()
    }
  })

  it("lights Breaker closed exactly while the generator breaker is closed, also in house load operation", () => {
    renderGeneration({ generatorBreaker: true })
    expect(screen.getByRole("img", { name: "Breaker closed: on" })).toBeTruthy()
    cleanup()
    renderGeneration({ generatorBreaker: false })
    expect(screen.getByRole("img", { name: "Breaker closed: off" })).toBeTruthy()
    cleanup()
    renderGeneration({ generatorBreaker: false, unitAuxBreaker: true }, { gridSupplyBreaker: false })
    expect(screen.getByRole("img", { name: "Breaker closed: off" })).toBeTruthy()
  })

  it("puts the Breaker closed lamp in the Generator Load group", () => {
    renderGeneration({ generatorBreaker: true })
    const group: HTMLElement | null = screen.getByRole("heading", { name: "Generator Load" }).closest(".board-group")
    expect(group?.querySelector("[aria-label='Breaker closed: on']")).not.toBeNull()
  })

  it("has no speed gauge, trip lamp or speed controls", () => {
    renderGeneration()
    expect(screen.queryByRole("meter", { name: "Speed gauge" })).toBeNull()
    expect(screen.queryByRole("img", { name: /Turbine trip/ })).toBeNull()
    expect(screen.queryByRole("button", { name: "Ramp up" })).toBeNull()
  })

  it("lights the sync LED and lets the breaker close within the band", () => {
    const fns = renderGeneration({ rpm: 3001, generatorBreaker: false })
    expect(screen.getByRole("img", { name: "Ready to close: on" })).toBeTruthy()
    const breaker: HTMLElement = screen.getByRole("switch", { name: "Generator breaker, cover down" })
    expect(breaker.getAttribute("aria-disabled")).toBeNull()
    fireEvent.click(breaker)
    expect(fns.toggleGeneratorBreaker).not.toHaveBeenCalled()
    expect(screen.getByRole("switch", { name: "Generator breaker, cover up" })).toBeTruthy()
    fireEvent.click(screen.getByRole("switch", { name: "Generator breaker, cover up" }))
    expect(fns.toggleGeneratorBreaker).toHaveBeenCalledTimes(1)
    expect(screen.getByRole("switch", { name: "Generator breaker, cover up" }).getAttribute("title")).toBeNull()
  })

  it("blocks the breaker outside the band, the reason as its tooltip", () => {
    const fns = renderGeneration({ rpm: 2500, generatorBreaker: false })
    expect(screen.getByRole("img", { name: "Ready to close: off" })).toBeTruthy()
    const blocked: HTMLElement = screen.getByRole("switch", { name: "Generator breaker, cover down" })
    expect(blocked.getAttribute("aria-disabled")).toBe("true")
    fireEvent.click(blocked)
    expect(screen.getByRole("switch", { name: "Generator breaker, cover up" })).toBeTruthy() // the cover still lifts
    fireEvent.click(screen.getByRole("switch", { name: "Generator breaker, cover up" }))
    expect(fns.toggleGeneratorBreaker).not.toHaveBeenCalled() // only the handle refuses
    expect(screen.getByRole("switch", { name: "Generator breaker, cover up" }).getAttribute("title")).toBe(
      "Slip is outside the synchronising window (0 to +4 rpm)",
    )
  })

  it("lights Ready to close only at a positive slip of 0 to +4 rpm", () => {
    for (const [rpm, state] of [[2999, "off"], [3000, "on"], [3004, "on"], [3005, "off"]] as const) {
      renderGeneration({ rpm })
      expect(screen.getByRole("img", { name: `Ready to close: ${state}` })).toBeTruthy()
      cleanup()
    }
  })

  describe("auto-sync turn switch (#203)", () => {
    const holdAt3000 = { speedMode: "hold", runUpPoint: 3000, rpm: 2998 } as const

    it("turns on in Hold at 3000 rpm, with the Hold at 3000 lamp lit", () => {
      const fns = renderGeneration(holdAt3000)
      expect(screen.getByRole("img", { name: "Hold at 3000: on" })).toBeTruthy()
      const auto: HTMLElement = screen.getByRole("switch", { name: "Auto-sync" })
      expect(auto.getAttribute("aria-disabled")).toBeNull()
      fireEvent.click(auto)
      expect(fns.toggleAutoSync).toHaveBeenCalledTimes(1)
    })

    it("is refused outside Hold at 3000, the lamp off and the reason as the tooltip", () => {
      const fns = renderGeneration({ speedMode: "free" })
      expect(screen.getByRole("img", { name: "Hold at 3000: off" })).toBeTruthy()
      const auto: HTMLElement = screen.getByRole("switch", { name: "Auto-sync" })
      expect(auto.getAttribute("aria-disabled")).toBe("true")
      expect(auto.querySelector("title")?.textContent).toBe("Hold at 3000 rpm with the breaker open first")
      fireEvent.click(auto)
      expect(fns.toggleAutoSync).not.toHaveBeenCalled()
    })

    it("shows AUTO while syncing and can be turned off", () => {
      const fns = renderGeneration({ ...holdAt3000, autoSync: true })
      const auto: HTMLElement = screen.getByRole("switch", { name: "Auto-sync" })
      expect(auto.getAttribute("aria-checked")).toBe("true")
      fireEvent.click(auto)
      expect(fns.toggleAutoSync).toHaveBeenCalledTimes(1)
    })

    it("is disabled with the Vital bus dead", () => {
      const fns = renderGeneration(holdAt3000, { vitalFeedBreaker: false, emyBreaker: false })
      const auto: HTMLElement = screen.getByRole("switch", { name: "Auto-sync" })
      expect(auto.getAttribute("aria-disabled")).toBe("true")
      fireEvent.click(auto)
      expect(fns.toggleAutoSync).not.toHaveBeenCalled()
    })
  })

  it("can always open a closed breaker", () => {
    const fns = renderGeneration({ rpm: 2500, generatorBreaker: true })
    const breaker: HTMLElement = screen.getByRole("switch", { name: "Generator breaker, cover down" })
    expect(breaker.getAttribute("aria-disabled")).toBeNull()
    expect(breaker.getAttribute("aria-checked")).toBe("true")
    fireEvent.click(breaker)
    fireEvent.click(screen.getByRole("switch", { name: "Generator breaker, cover up" }))
    expect(fns.toggleGeneratorBreaker).toHaveBeenCalledTimes(1)
  })

  it("applies a typed load setpoint on Enter and ignores garbage", () => {
    const fns = renderGeneration({ generatorBreaker: true, rpm: 3000 })
    const input: HTMLInputElement = screen.getByLabelText("Load setpoint (MW)")
    fireEvent.change(input, { target: { value: "120" } })
    fireEvent.keyDown(input, { key: "Enter" })
    expect(fns.setLoadSetpoint).toHaveBeenCalledWith(120)
    fireEvent.blur(input)
    expect(fns.setLoadSetpoint).toHaveBeenCalledTimes(1)
  })

  it("applies the load setpoint on blur", () => {
    const fns = renderGeneration({ generatorBreaker: true, rpm: 3000 })
    const input: HTMLInputElement = screen.getByLabelText("Load setpoint (MW)")
    fireEvent.change(input, { target: { value: "55" } })
    fireEvent.blur(input)
    expect(fns.setLoadSetpoint).toHaveBeenCalledWith(55)
  })

  it("disables the load setpoint with the reason as its tooltip when the breaker is open", () => {
    renderGeneration({ generatorBreaker: false })
    const field: HTMLInputElement = screen.getByLabelText("Load setpoint (MW)")
    expect(field.disabled).toBe(true)
    expect(field.title).toBe("Close the generator breaker first")
  })

  it("shows the ramped load reference next to the generator load (#201)", () => {
    renderGeneration({ electricOutput: 41.96, loadReference: 42.5, loadSetpoint: 100, generatorBreaker: true })
    expect(screen.getByLabelText("Generator load").textContent).toBe("42.0 MW")
    expect(screen.getByLabelText("Load reference").textContent).toBe("42.5 MW")
  })

  it("reads the generator load below zero while motoring, on the readout and on the dial (#201)", () => {
    renderGeneration({ electricOutput: -5.01, generatorBreaker: true })
    expect(screen.getByLabelText("Generator load").textContent).toBe("-5.0 MW")
    const dial: HTMLElement = screen.getByRole("meter", { name: "Generator load dial" })
    expect(dial.getAttribute("aria-valuemin")).toBe("-50")
    expect(dial.getAttribute("aria-valuenow")).toBe("-5.01")
  })

  it("shows the net output, negative by its minus sign only", () => {
    renderGeneration({ electricOutput: 0, generatorBreaker: false }, { auxiliaryLoad: 4.2 })
    expect(screen.getByLabelText("Net output").textContent).toBe("-4.2 MW")
  })

  it("shows the net output as generator load minus auxiliary load", () => {
    renderGeneration({ electricOutput: 50, generatorBreaker: true }, { auxiliaryLoad: 4.5 })
    expect(screen.getByLabelText("Net output").textContent).toBe("45.5 MW")
  })

  it("leaves the setpoint enabled with the generator breaker closed, whichever breaker feeds the bus (#189)", () => {
    renderGeneration({ generatorBreaker: true }, { gridSupplyBreaker: true })
    expect(screen.getByLabelText<HTMLInputElement>("Load setpoint (MW)").disabled).toBe(false)
    cleanup()
    renderGeneration({ generatorBreaker: true, unitAuxBreaker: true }, { gridSupplyBreaker: false })
    expect(screen.getByLabelText<HTMLInputElement>("Load setpoint (MW)").disabled).toBe(false)
  })

  it("in house load operation (generator breaker open, unit aux closed) disables the setpoint controls: close the generator breaker first", () => {
    const fns = renderGeneration({ generatorBreaker: false, unitAuxBreaker: true }, { gridSupplyBreaker: false })
    const field: HTMLInputElement = screen.getByLabelText("Load setpoint (MW)")
    expect(field.disabled).toBe(true)
    expect(field.title).toBe("Close the generator breaker first")
    fireEvent.keyDown(screen.getByRole("meter", { name: "Load setpoint knob" }), { key: "ArrowUp" })
    expect(fns.setLoadSetpoint).not.toHaveBeenCalled()
  })
})
