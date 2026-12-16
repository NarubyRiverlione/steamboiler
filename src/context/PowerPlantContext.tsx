import { Dispatch, createContext, useContext } from "react"
import PowerPlantState, { EmySelector, SpeedMode } from "./PowerPlantState"
import { PlaybackSpeed } from "./Playback"
import PowerPlantAction from "./PowerPlantActions"

type PowerPlantContextType = {
  state: PowerPlantState
  dispatch: Dispatch<PowerPlantAction>
  // Time control (outside the plant state)
  playbackSpeed: PlaybackSpeed
  simulatedSeconds: number
  setPlaybackSpeed: (speed: PlaybackSpeed) => void
  // Action creators
  setGasRate: (gasRateCommand: number) => void // the gas knob, -1 to 1
  toggleDrainValve: () => void
  // Turbine RPM Control
  adjustBypassValve: (amount: number) => void
  toggleMainSteamValve: () => void
  adjustTurbineValve: (amount: number) => void
  setSpeedMode: (speedMode: SpeedMode) => void
  selectRunUpPoint: (runUpPoint: number) => void
  toggleGeneratorBreaker: () => void
  toggleAutoSync: () => void
  toggleGridSupplyBreaker: () => void // never refused; with no control power the reducer ignores it; closing it opens the unit aux breaker (#189)
  toggleUnitAuxBreaker: () => void // closes only inside the ±2 rpm window and opens the grid supply breaker with it (#189); with no control power the reducer ignores it
  toggleVitalFeedBreaker: () => void
  toggleSafetyFeedBreaker: () => void
  setEmySelector: (selector: EmySelector) => void // the EMY diesel selector (#198); the EMY breaker has no control
  // Onsite diesel (#175, ADR 0053)
  setDieselRun: (run: boolean) => void
  toggleDieselBreaker: () => void // never refused here; the reducer ignores a refused close
  setLoadSetpoint: (loadSetpoint: number) => void
  // Lube oil (ADR 0050)
  toggleOilPump: () => void
  // Turning gear (ADR 0051)
  toggleTurningGear: () => void
  // Gland seal steam (ADR 0047)
  toggleGlandSteam: () => void
  // Superheater attemperator
  setAttemperatorAuto: (auto: boolean) => void
  adjustSprayValve: (amount: number) => void
  // Deaerator
  toggleDeaeratorVent: () => void
  adjustFeedPumpValvePosition: (amount: number) => void
  // Condenser
  toggleAirExtractionPump: () => void
  toggleSjae: () => void
  adjustSjaeValvePosition: (amount: number) => void
  adjustRecirculationPumpValvePosition: (amount: number) => void
  adjustCondensationPumpValvePosition: (amount: number) => void
  adjustMakeupValvePosition: (amount: number) => void
  adjustRejectValvePosition: (amount: number) => void
}

// Context
export const PowerPlantContext = createContext<PowerPlantContextType | undefined>(undefined)

// Hook
function usePowerPlant() {
  const context = useContext(PowerPlantContext)

  if (context === undefined) {
    throw new Error("usePowerPlant must be used within a PowerPlantProvider")
  }

  return context
}

export default usePowerPlant
