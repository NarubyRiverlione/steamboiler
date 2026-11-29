/**
 * Reverse power relay (ANSI 32, #202, ADR 0027): the generator motoring on the grid draws power to turn the shaft and
 * overheats the last LP stages by windage. Pickup at minus half the sim's own motoring power, two timed stages.
 */
import { CstSimulation } from "../const"
import { TurbineState } from "../PowerPlantState"
import { motoringPowerMW } from "../../utils/turbineCalculations"
import { openedGeneratorBreaker } from "./GeneratorBreaker"
import { turbineTrip } from "./TurbineTick"

const { CstTurbine } = CstSimulation

// MW: the output below which the relay picks up
export const ReversePowerPickup: number = -CstTurbine.ReversePowerPickupShare * motoringPowerMW

// Half a tick of slack, so a delay that is a whole number of ticks is reached on that tick despite the float sum
const isPast = (time: number, delay: number): boolean => time >= delay - CstSimulation.DeltaTime / 2

type RelayTimers = Pick<TurbineState, "sequentialReversePowerTime" | "backupReversePowerTime">

const timersCleared: RelayTimers = { sequentialReversePowerTime: 0, backupReversePowerTime: 0 }

// One tick more on each timer: the sequential one only while the turbine is tripped, the backup one always
const timersAfter = ({ turbineTripped, sequentialReversePowerTime, backupReversePowerTime }: TurbineState): RelayTimers => ({
  sequentialReversePowerTime: turbineTripped ? sequentialReversePowerTime + CstSimulation.DeltaTime : 0,
  backupReversePowerTime: backupReversePowerTime + CstSimulation.DeltaTime,
})

// Past either delay the breaker opens; the backup stage also trips a turbine that is not tripped yet
function stagesActed(timed: TurbineState): TurbineState {
  const sequential: boolean = isPast(timed.sequentialReversePowerTime, CstTurbine.ReversePowerSequentialDelay)
  const backup: boolean = isPast(timed.backupReversePowerTime, CstTurbine.ReversePowerBackupDelay)
  if (!sequential && !backup) return timed
  const tripped: TurbineState = timed.turbineTripped ? timed : { ...timed, ...turbineTrip }
  return { ...openedGeneratorBreaker(tripped), ...timersCleared, reversePowerTripped: true }
}

/**
 * One tick of the relay, after the turbine has its output for the tick. The sequential stage (armed only while the turbine
 * is tripped) opens the breaker after its delay; the backup stage (motoring without a trip) trips the turbine and opens it
 * after its own. With the Safety bus dead (no control power, ADR 0055) the timers run on but nothing opens.
 *
 * @param turbine - The turbine state after this tick's TurbineTick.
 * @param controlPower - True with the Safety bus live: the relay can open the breaker.
 * @returns The turbine state with the timers advanced and, past a delay, the breaker open.
 */
export function ReversePowerTick(turbine: TurbineState, controlPower: boolean): TurbineState {
  const pickedUp: boolean = turbine.generatorBreaker && turbine.electricOutput < ReversePowerPickup
  if (!pickedUp) return { ...turbine, ...timersCleared }
  const timed: TurbineState = { ...turbine, ...timersAfter(turbine) }
  return controlPower ? stagesActed(timed) : timed
}
