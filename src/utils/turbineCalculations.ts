import { CstSimulation } from "../context/const"
import { SpeedMode, TurbineState } from "../context/PowerPlantState"
import { ratedExtractionShare, shaftDropWithExtraction } from "./extractionHeater"

const { CstCondenser, CstTurbine } = CstSimulation

// True when the turbine runs within the breaker margin of sync speed
export const isAtSyncSpeed = (rpm: number): boolean =>
  Math.abs(rpm - CstTurbine.SyncRPM) <= CstTurbine.BreakerRPMMargin

// The generator breaker's close window (#203, ADR 0027): slip 0 to +SyncSlipMax rpm, the generator at or above the grid, never below
export const isInSyncWindow = (rpm: number): boolean => rpm >= CstTurbine.SyncRPM && rpm <= CstTurbine.SyncRPM + CstTurbine.SyncSlipMax

// Generator frequency in Hz, set by shaft speed alone: f = rpm x poles / 120
export const generatorFrequency = (rpm: number): number => (rpm * CstTurbine.GeneratorPoles) / 120
// The shaft speed that makes the given grid frequency: 60 × f on two poles (#208)
export const syncSpeedAt = (frequency: number): number => (frequency * 120) / CstTurbine.GeneratorPoles

// Hold engages, and Ramp up hands over to it, only within the engage window of the selected run-up point
export const isWithinHoldWindow = (rpm: number, runUpPoint: number): boolean =>
  Math.abs(rpm - runUpPoint) <= CstTurbine.HoldEngageWindow

// The generator is connected while the generator breaker (the grid) or the unit aux breaker (the island) is closed (#189)
export const isGeneratorConnected = ({ generatorBreaker, unitAuxBreaker }: TurbineState): boolean => generatorBreaker || unitAuxBreaker

// The MW controller owns the valve while synchronised on the grid; in house load operation the speed PID does (#201)
export const isMwControlled = ({ generatorBreaker, speedMode }: TurbineState): boolean => generatorBreaker && speedMode === "synchronised"

// With a breaker closed (Synchronised, or the window after a trip) no speed mode or run-up point may be chosen (#135)
const BreakerClosedRefusal = "Generator synchronised: open the breaker to change the speed mode"

// Why a speed mode change is refused, or undefined when it is allowed (Free always is). The reducer refuses on it
// and the UI shows it on the disabled control.
export function speedModeRefusal(turbine: TurbineState, mode: SpeedMode): string | undefined {
  if (isGeneratorConnected(turbine)) return BreakerClosedRefusal
  if (mode === "rampUp") return rampUpRefusal(turbine)
  if (mode === "hold") return holdRefusal(turbine)
  return undefined
}

function rampUpRefusal({ mainSteamValve, rpm, runUpPoint }: TurbineState): string | undefined {
  if (!mainSteamValve) return "Open the main steam valve first"
  return runUpPoint <= rpm ? "Select a run-up point above the current speed" : undefined
}

function holdRefusal({ rpm, runUpPoint }: TurbineState): string | undefined {
  return isWithinHoldWindow(rpm, runUpPoint)
    ? undefined
    : `Hold engages only within ±${String(CstTurbine.HoldEngageWindow)} rpm of the run-up point`
}

// Why selecting a run-up point is refused, or undefined when it is allowed: in Free any point selects the target,
// in Ramp up or Hold only a point above the current speed, with the main steam valve open, restarts Ramp up
export function runUpPointRefusal(turbine: TurbineState, point: number): string | undefined {
  if (isGeneratorConnected(turbine)) return BreakerClosedRefusal
  if (!CstTurbine.RunUpPoints.includes(point)) return "Not a run-up point"
  if (turbine.speedMode === "free") return undefined
  if (!turbine.mainSteamValve) return "Open the main steam valve first"
  if (point <= turbine.rpm) return "Ramp up only goes up: switch to Free to slow down"
  return undefined
}

// True when boiler pressure (bar) is above the main steam valve minimum: only then may the valve open or stay open (ADR 0026)
export const isAboveMainSteamValveMinimum = (boilerPressure: number): boolean =>
  boilerPressure > CstTurbine.MainSteamValveMinimumPressure

// True when condenser pressure (mbar absolute) is above the vacuum limit; a deep vacuum is never refused (ADR 0003)
export const isAboveVacuumLimit = (condenserPressure: number): boolean => condenserPressure > CstCondenser.VacuumLimit

// True when the turbine speed (rpm) is at or above the overspeed limit MaxRPM: an open valve trips, an opening is refused (ADR 0040)
export const isAtOverspeed = (rpm: number): boolean => rpm >= CstTurbine.MaxRPM

// Highest turbine valve position allowed: above the vacuum limit the valve may close but not open further
export const maxTurbineValvePosition = (currentPosition: number, condenserPressure: number): number =>
  isAboveVacuumLimit(condenserPressure) ? currentPosition : 1

const RadPerSecPerRpm = (2 * Math.PI) / 60
const JPerKJ = 1000 // kJ to J, so kg/s x kJ/kg gives W

const syncSpeed: number = CstTurbine.SyncRPM * RadPerSecPerRpm // ω_s, rad/s

// Rated electric output S in W: rated flow x the drop that does work (the rated drop less what the extraction steam no
// longer does after the tap, ADR 0031) x turbine and generator efficiency
const ratedOutput: number =
  CstTurbine.RatedSteamFlow *
  shaftDropWithExtraction(
    CstTurbine.ValveRatingPressure,
    CstCondenser.OptimalPressure / 1000,
    CstTurbine.RatedSteamFlow,
    ratedExtractionShare * CstTurbine.RatedSteamFlow,
    CstTurbine.RatedSteamTemperature,
  ) *
  JPerKJ *
  CstTurbine.IsentropicEfficiency *
  CstTurbine.GeneratorEfficiency

/**
 * Share of the full-speed shaft work the steam gives per kg at this speed (0-1): the torque of calculateRPM times the
 * speed, x(2 - x) with x = rpm / sync rpm. Zero at standstill, 1 at sync speed.
 */
export function shaftWorkFraction(rpm: number): number {
  const speedRatio: number = rpm / CstTurbine.SyncRPM
  return Math.max(0, Math.min(1, speedRatio * (2 - speedRatio)))
}

/** Rated electric output in MW (152.4 since #113): it sizes the shaft, is the base of the load rate and the per-unit base of the MW controller. */
export const ratedOutputMW: number = ratedOutput / 1e6

// Load reference step per tick in MW: the reference moves at one fixed rate, up and down (ADR 0027, #201)
const loadStepPerTick: number = (CstTurbine.LoadRate * ratedOutputMW * CstSimulation.DeltaTime) / 60

/** The load reference after one tick of moving toward the setpoint at the load rate; never overshoots it. */
export function loadAfter(load: number, loadSetpoint: number): number {
  return load < loadSetpoint
    ? Math.min(loadSetpoint, load + loadStepPerTick)
    : Math.max(loadSetpoint, load - loadStepPerTick)
}

/**
 * The MW controller's valve step for one tick (#201, ADR 0027): pure integral, Ki x the error in pu of the rated output,
 * no proportional term and no transducer lag. The valve position is the integral, so it is bumpless from the position at the close.
 */
export const mwControllerValveStep = (loadReference: number, electricOutput: number): number =>
  (CstTurbine.MwControllerKi * (loadReference - electricOutput) * CstSimulation.DeltaTime) / ratedOutputMW

// Why the load setpoint cannot be set, or undefined when it can: only with the breaker closed, in any speed mode.
// The reducer refuses on it and the UI shows it on the disabled control.
export function loadSetpointRefusal({ generatorBreaker }: TurbineState): string | undefined {
  return generatorBreaker ? undefined : "Close the generator breaker first"
}

// Why the generator breaker cannot close, or undefined when it can: only inside the positive-slip window (0 to +SyncSlipMax rpm, #203).
// Opening is never refused. The safety bus rule (control power, ADR 0053) is separate and shows no reason.
export function generatorBreakerCloseRefusal({ generatorBreaker, rpm }: TurbineState): string | undefined {
  return generatorBreaker || isInSyncWindow(rpm) ? undefined : "Slip is outside the synchronising window (0 to +4 rpm)"
}

// Why auto-sync cannot be turned on, or undefined when it can: only in Hold at the 3000 rpm run-up point with the breaker open (#203). Turning it off is never refused.
export function autoSyncRefusal({ speedMode, runUpPoint, generatorBreaker }: TurbineState): string | undefined {
  return !generatorBreaker && speedMode === "hold" && runUpPoint === CstTurbine.SyncRPM ? undefined : "Hold at 3000 rpm with the breaker open first"
}

// The ±BreakerRPMMargin window applies with the generator breaker open only (#189, #211): synchronised, the shaft follows the grid and ANSI 81 protects
export const isInBreakerWindow = ({ generatorBreaker, rpm }: TurbineState): boolean => generatorBreaker || isAtSyncSpeed(rpm)

// The unit aux breaker closes inside the window while the generator breaker is open, and always while synchronised
export function unitAuxBreakerCloseRefusal(turbine: TurbineState): string | undefined {
  return turbine.unitAuxBreaker || isInBreakerWindow(turbine) ? undefined : "Speed is outside the synchronising window"
}

// Shaft inertia in kg·m²: J = 2·H·S / ω_s²
const inertia: number = (2 * CstTurbine.InertiaConstant * ratedOutput) / syncSpeed ** 2

// Loss torque coefficient in N·m·s²: loss power k·ω³ equals the no-load shaft power at sync speed
const noLoadPower: number =
  CstTurbine.NoLoadFlowFraction *
  CstTurbine.RatedSteamFlow *
  CstTurbine.RatedEnthalpyDrop *
  JPerKJ *
  CstTurbine.IsentropicEfficiency
const lossCoefficient: number = noLoadPower / syncSpeed ** 3

/**
 * Electric output in MW at sync speed on the stiff grid (#201, ADR 0027): the steam's shaft power less the shaft loss at
 * 3000 rpm (the no-load power), x generator efficiency. Negative with too little steam: the generator motors.
 *
 * @param steamFlow - The steam flow through the turbine in kg/s
 * @param enthalpyDrop - The drop that does work in kJ/kg
 * @returns The electric output in MW
 */
export function syncOutputMW(steamFlow: number, enthalpyDrop: number): number {
  const shaftPower: number = Math.max(0, steamFlow * enthalpyDrop * JPerKJ * CstTurbine.IsentropicEfficiency)
  return ((shaftPower - noLoadPower) * CstTurbine.GeneratorEfficiency) / 1e6
}

// MW the generator draws from the grid to turn the shaft at sync speed with no steam: the shaft loss at 3000 rpm (#202)
export const motoringPowerMW: number = -syncOutputMW(0, 0)

/**
 * Calculates the RPM of the turbine after one tick from the shaft power the steam delivers.
 * Shaft power P = flow x enthalpy drop x isentropic efficiency (W). Torque follows T = (P / ω_s)(2 − ω / ω_s):
 * twice the sync-speed torque at standstill and no division by zero. Losses take torque k·ω² (power ∝ ω³),
 * calibrated so the no-load flow holds sync speed. J·dω/dt = T − k·ω² − T_load, with J derived from H (ADR 0021).
 * The generator load is a constant power: T_load = (load / generator efficiency) / ω (ADR 0027). Used with the generator
 * breaker open only (house load operation); on the grid the speed is held and the output is syncOutputMW (#201).
 *
 * @param currentRPM - The current RPM of the turbine
 * @param steamFlow - The steam flow through the turbine in kg/s
 * @param enthalpyDrop - Isentropic enthalpy drop from boiler to condenser pressure in kJ/kg
 * @param loadMW - The electric load the generator carries in MW: the auxiliary load in house load operation, else 0
 * @returns The new RPM value
 */
export function calculateRPM(currentRPM: number, steamFlow: number, enthalpyDrop: number, loadMW = 0): number {
  const omega: number = currentRPM * RadPerSecPerRpm
  const shaftPower: number = Math.max(0, steamFlow * enthalpyDrop * JPerKJ * CstTurbine.IsentropicEfficiency)
  const steamTorque: number = (shaftPower / syncSpeed) * (2 - omega / syncSpeed)
  const lossTorque: number = lossCoefficient * omega ** 2
  const loadTorque: number = omega > 0 ? (loadMW * 1e6) / CstTurbine.GeneratorEfficiency / omega : 0
  const angularAcceleration: number = (steamTorque - lossTorque - loadTorque) / inertia
  const newOmega: number = Math.max(0, omega + angularAcceleration * CstSimulation.DeltaTime)
  return newOmega / RadPerSecPerRpm
}

/**
 * Calculates the valve adjustment needed to maintain the RPM setpoint in hold mode.
 * Uses a PID controller whose derivative acts on the measured rpm (not the error), so engaging
 * the controller or changing the setpoint gives no derivative kick and D needs no controller memory.
 * 
 * @param currentRPM - The RPM after this tick
 * @param previousRPM - The RPM before this tick
 * @param setPointRPM - The target RPM
 * @param integralError - The accumulated error over time
 * @param deltaTime - The simulation time step in seconds
 * @returns Object containing the valve adjustment and the updated integral error
 */
export function calculateValveAdjustment(
  currentRPM: number,
  previousRPM: number,
  setPointRPM: number,
  integralError: number,
  deltaTime: number
): {
  valveAdjustment: number,
  newIntegralError: number
} {
  const error = setPointRPM - currentRPM
  
  // Proportional term
  const P = CstTurbine.PID_Kp * error
  
  // Integral term (with anti-windup)
  const newIntegralError = Math.max(-1, Math.min(1, integralError + error * deltaTime))
  const I = CstTurbine.PID_Ki * newIntegralError
  
  // Derivative term on measurement: damps a rising rpm
  const D = -CstTurbine.PID_Kd * (currentRPM - previousRPM) / deltaTime
  
  return {
    valveAdjustment: P + I + D,
    newIntegralError
  }
}
