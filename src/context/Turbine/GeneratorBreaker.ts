/**
 * The generator breaker opening (ADR 0027): the one way it opens, shared by the operator, the local trip and the reverse
 * power relay (#202). Whenever it opens, the load, the load reference and the setpoint are 0.
 */
import { CstSimulation } from "../const"
import { TurbineState } from "../PowerPlantState"

const { CstTurbine } = CstSimulation

// Hold at sync speed: a load rejection is caught by the speed controls (#135, #201, ADR 0027)
const holdAtSync: Pick<TurbineState, "speedMode" | "runUpPoint" | "pidIntegralError" | "speedReference"> = {
  speedMode: "hold",
  runUpPoint: CstTurbine.SyncRPM,
  pidIntegralError: 0,
  speedReference: CstTurbine.SyncRPM,
}

// With the unit aux breaker closed the generator goes on to carry the bus alone (house load operation): the governor stays in force and the tick sets the load.
// Otherwise Synchronised ends in Hold at sync speed; Free (after a trip) stays Free (#201)
export function openedGeneratorBreaker(turbine: TurbineState): TurbineState {
  const opened: TurbineState = { ...turbine, generatorBreaker: false, loadSetpoint: 0, loadReference: 0 }
  if (turbine.unitAuxBreaker) return opened
  const mode: Partial<TurbineState> = turbine.speedMode === "synchronised" ? holdAtSync : {}
  return { ...opened, electricOutput: 0, ...mode }
}
