import { CstGrid, CstSimulation } from "../const"
import {
  calculateRPM,
  calculateValveAdjustment,
  isAboveMainSteamValveMinimum,
  isAboveVacuumLimit,
  isAtOverspeed,
  isAtSyncSpeed,
  isInSyncWindow,
  isMwControlled,
  isWithinHoldWindow,
  loadAfter,
  maxTurbineValvePosition,
  mwControllerValveStep,
  syncOutputMW,
  syncSpeedAt,
} from "../../utils/turbineCalculations"
import { shaftDropWithExtraction } from "../../utils/extractionHeater"
import { OilState, SpeedMode, TurbineState } from "../PowerPlantState"
import { isBelowOilTripLimit, isTurbineRunning } from "../Oil/OilTick"

const { CstTurbine } = CstSimulation

const MbarPerBar = 1000
const SecondsPerMinute = 60

/**
 * turbineTick - Updates the turbine state for each simulation tick.
 * With the generator breaker closed the grid frequency sets the speed (60 × f, #208), the output comes from the steam and the MW
 * controller moves the valve (#201, ADR 0027); with it open the shaft is free and the speed controls move the valve.
 *
 * @param turbineState - The current turbine state.
 * @param boilerPressure - The current boiler pressure.
 * @param condenserPressure - The current condenser pressure (mbar absolute), checked against the vacuum limit.
 * @param extractionFlow - The steam (kg/s) the heater took at the tap in the last tick, which no longer does work after the tap (ADR 0031).
 * @param steamTemperature - The steam temperature (°C) after the superheater (ADR 0044); saturated steam when left out.
 * @param rollPermissive - False below the lube oil permissive pressure (ADR 0050) or on a stopped rotor off the turning gear (ADR 0051): the Ramp up / Hold PID may not open the valve.
 * @param auxiliaryLoad - The plant's auxiliary load (MW), defaults to 0: with the unit auxiliary breaker closed (`unitAuxBreaker`, house load operation, #182) the generator carries it at once and the load setpoint is ignored; otherwise it is not carried by the shaft.
 * @param gridFrequency - The grid frequency (Hz) of the last tick (#208): while synchronised the shaft runs at 60 × it; defaults to 50 Hz.
 * @returns The updated turbine state.
 */
function TurbineTick(
  turbineState: TurbineState,
  boilerPressure: number,
  condenserPressure: number,
  extractionFlow = 0,
  steamTemperature = 0,
  rollPermissive = true,
  auxiliaryLoad = 0,
  gridFrequency: number = CstGrid.NominalFrequency,
): TurbineState {
  const shaft: ShaftTick = shaftTick(turbineState, boilerPressure, condenserPressure, extractionFlow, steamTemperature, auxiliaryLoad, gridFrequency)
  const { newRPM, connected } = shaft

  // Above the vacuum limit (ADR 0003) or at the overspeed limit (ADR 0040) an open valve trips
  if (isTripCondition(newRPM, condenserPressure) && turbineState.turbineValvePosition > 0) return { ...shaft.ticked, ...turbineTrip }

  const ticked: TurbineState = autoSyncTick(shaft.ticked, newRPM)
  const maxPosition: number =
    turbineState.turbineTripped || !rollPermissive ? turbineState.turbineValvePosition : maxTurbineValvePosition(turbineState.turbineValvePosition, condenserPressure)
  if (isMwControlled(ticked)) return { ...ticked, turbineValvePosition: mwControllerValve(ticked, maxPosition) }
  return { ...ticked, ...speedControlTick(turbineState, newRPM, connected, maxPosition) }
}

// Auto-sync (#203, ADR 0027): in Hold, the breaker closes at once when the slip is in the window, at 0 MW, entering Synchronised, and the
// switch turns itself off. It also turns itself off when the turbine leaves Hold (a trip) or the breaker was closed by hand.
function autoSyncTick(turbineState: TurbineState, newRPM: number): TurbineState {
  if (!turbineState.autoSync) return turbineState
  if (turbineState.generatorBreaker || turbineState.speedMode !== "hold") return { ...turbineState, autoSync: false }
  if (!isInSyncWindow(newRPM)) return turbineState
  return {
    ...turbineState,
    autoSync: false,
    generatorBreaker: true,
    speedMode: "synchronised",
    runUpPoint: CstTurbine.SyncRPM,
    speedReference: CstTurbine.SyncRPM,
    pidIntegralError: 0,
    loadSetpoint: 0,
    loadReference: 0,
  }
}

// MW controller (#201): the valve moves toward the load reference, never past maxPosition; it holds with the main steam valve closed
const mwControllerValve = ({ mainSteamValve, turbineValvePosition, loadReference, electricOutput }: TurbineState, maxPosition: number): number =>
  mainSteamValve ? Math.max(0, Math.min(maxPosition, turbineValvePosition + mwControllerValveStep(loadReference, electricOutput))) : turbineValvePosition

// True above the vacuum limit (ADR 0003) or at the overspeed limit (ADR 0040)
const isTripCondition = (rpm: number, condenserPressure: number): boolean =>
  isAboveVacuumLimit(condenserPressure) || isAtOverspeed(rpm)

type ShaftTick = { ticked: TurbineState; newRPM: number; connected: boolean }

// The shaft and the generator for one tick: the enthalpy drop (less what the extraction steam no longer does after the tap)
// gives the shaft power. On the grid (generator breaker closed) the speed is held; off it the shaft is free (ADR 0027).
function shaftTick(
  turbineState: TurbineState,
  boilerPressure: number,
  condenserPressure: number,
  extractionFlow: number,
  steamTemperature: number,
  auxiliaryLoad: number,
  gridFrequency: number,
): ShaftTick {
  const enthalpyDrop: number = shaftDropWithExtraction(
    boilerPressure,
    condenserPressure / MbarPerBar,
    turbineState.turbineSteamFlowOut,
    extractionFlow,
    steamTemperature,
  )
  return turbineState.generatorBreaker ? gridTick(turbineState, enthalpyDrop, gridFrequency) : freeShaftTick(turbineState, enthalpyDrop, auxiliaryLoad)
}

// On the grid (#201, #208): the grid frequency sets the shaft speed, 60 × f; the plant's own swing is not solved, its inertia is
// part of the system's (GridTick). The output is the steam's shaft power less the loss, negative when motoring. The breaker has
// no speed auto-open; the load reference ramps toward the setpoint.
function gridTick(turbineState: TurbineState, enthalpyDrop: number, gridFrequency: number): ShaftTick {
  const rpm: number = syncSpeedAt(gridFrequency)
  const ticked: TurbineState = {
    ...turbineState,
    rpm,
    electricOutput: syncOutputMW(turbineState.turbineSteamFlowOut, enthalpyDrop),
    loadReference: loadAfter(turbineState.loadReference, turbineState.loadSetpoint),
  }
  return { ticked, newRPM: rpm, connected: true }
}

// The free shaft: in house load operation (unit aux breaker closed, #182, #189) the auxiliary load is a resisting torque,
// stepped at once; the unit aux breaker auto-opens outside the sync margin and the load drops with it
function freeShaftTick(turbineState: TurbineState, enthalpyDrop: number, auxiliaryLoad: number): ShaftTick {
  const load: number = turbineState.unitAuxBreaker ? auxiliaryLoad : 0
  const newRPM: number = calculateRPM(turbineState.rpm, turbineState.turbineSteamFlowOut, enthalpyDrop, load)
  const unitAuxBreaker: boolean = turbineState.unitAuxBreaker && isAtSyncSpeed(newRPM)
  const ticked: TurbineState = {
    ...turbineState,
    electricOutput: unitAuxBreaker ? load : 0,
    loadSetpoint: 0,
    loadReference: 0,
    rpm: newRPM,
    unitAuxBreaker,
  }
  return { ticked, newRPM, connected: unitAuxBreaker }
}

// The Ramp up / Hold PID may move the valve, never past the cap; while tripped it may not open (only a trip reset clears the flag, ADR 0043).
// The unit aux breaker auto-opening this tick (house load operation) ends Synchronised in Hold at sync speed, so the governor survives a load rejection (#135)
function speedControlTick(
  turbineState: TurbineState,
  newRPM: number,
  connected: boolean,
  maxPosition: number,
): Pick<TurbineState, "runUpPoint"> & SpeedControl {
  const lostSync: boolean = turbineState.speedMode === "synchronised" && !connected
  const control: TurbineState = lostSync ? { ...turbineState, speedMode: "hold", runUpPoint: CstTurbine.SyncRPM } : turbineState
  const pid = updateTurbineValve(control, newRPM, maxPosition)
  return { runUpPoint: control.runUpPoint, ...pid }
}

type SpeedControl = Pick<TurbineState, "turbineValvePosition" | "pidIntegralError" | "speedMode" | "speedReference">

// Turbine trip: valve fully closed, back to Free and the integral cleared, so nothing reopens it on its own
export const turbineTrip: Pick<TurbineState, keyof SpeedControl | "turbineTripped" | "autoSync"> = {
  turbineValvePosition: 0,
  speedMode: "free",
  pidIntegralError: 0,
  speedReference: 0,
  turbineTripped: true,
  autoSync: false,
}

// Turbine trip from outside the turbine (boiler high-high level, ADR 0041): an open valve trips, a shut one is left alone
export function TurbineTripWhenOpen(turbineState: TurbineState): TurbineState {
  return turbineState.turbineValvePosition > 0 ? { ...turbineState, ...turbineTrip } : turbineState
}

// Turbine trip on low lube oil header pressure (ADR 0050): a running turbine (rpm above the running speed or the valve open) trips, a stopped one does not
export function TurbineTripOnLowOil(turbineState: TurbineState, oil: OilState): TurbineState {
  return isBelowOilTripLimit(oil) && isTurbineRunning(turbineState) ? { ...turbineState, ...turbineTrip } : turbineState
}

// Low-pressure closure: at or below the minimum pressure at the start of the tick the main steam valve closes, before
// any steam leaves, until the operator reopens it above the limit. An open turbine valve makes it a turbine trip (ADR 0026)
export function MainSteamValveLowPressureClosure(turbineState: TurbineState, boilerPressure: number): TurbineState {
  if (!turbineState.mainSteamValve || isAboveMainSteamValveMinimum(boilerPressure)) return turbineState
  const trip = turbineState.turbineValvePosition > 0 ? turbineTrip : {}
  return { ...turbineState, mainSteamValve: false, ...trip }
}

// Ramp up: the reference climbs at the run-up rate and stops at the point; Hold aims at the point itself and
// Synchronised at sync speed; auto-sync raises the Hold reference by AutoSyncOffset (#203)
const speedReferenceAfter = (speedMode: SpeedMode, runUpPoint: number, speedReference: number, autoSync: boolean): number =>
  speedMode === "synchronised"
    ? CstTurbine.SyncRPM
    : speedMode === "hold"
      ? runUpPoint + (autoSync ? CstTurbine.AutoSyncOffset : 0)
      : Math.min(runUpPoint, speedReference + (CstTurbine.RunUpRate * CstSimulation.DeltaTime) / SecondsPerMinute)

// Ramp up and Hold PID: the integral lives in the turbine state, the derivative uses the rpm before this tick.
// It never moves the valve above maxPosition (the current position above the vacuum limit).
function updateTurbineValve(turbineState: TurbineState, newRPM: number, maxPosition: number): SpeedControl {
  const { speedMode, mainSteamValve, turbineValvePosition, pidIntegralError, rpm, runUpPoint, speedReference, autoSync } = turbineState
  // inactive (Free or Main Steam Valve closed): the integral resets and the reference follows the speed, so every
  // (re)engage starts fresh from the current speed; the mode itself stays
  if (speedMode === "free" || !mainSteamValve) {
    return { turbineValvePosition, pidIntegralError: 0, speedMode, speedReference: newRPM }
  }

  const reference: number = speedReferenceAfter(speedMode, runUpPoint, speedReference, autoSync)

  const { valveAdjustment, newIntegralError } = calculateValveAdjustment(
    newRPM,
    rpm,
    reference,
    pidIntegralError,
    CstSimulation.DeltaTime,
  )

  // Arrival: the reference is at the point and the turbine is within the window of it
  const arrived: boolean = speedMode === "rampUp" && reference >= runUpPoint && isWithinHoldWindow(newRPM, runUpPoint)

  return {
    turbineValvePosition: Math.max(0, Math.min(maxPosition, turbineValvePosition + valveAdjustment)),
    pidIntegralError: newIntegralError,
    speedMode: arrived ? "hold" : speedMode,
    speedReference: reference,
  }
}

export default TurbineTick
