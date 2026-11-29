/**
 * Reverse power relay (ANSI 32, #202, ADR 0027): the generator motoring on the grid draws power to turn the shaft and
 * overheats the last LP stages by windage. Pickup at minus half the sim's own motoring power, two timed stages.
 */
import { CstSimulation } from "../const"
import { TurbineState } from "../PowerPlantState"
import { motoringPowerMW } from "../../utils/turbineCalculations"
import { openGeneratorBreaker } from "./GeneratorBreaker"
import { turbineTrip } from "./TurbineTick"

const { CstTurbine } = CstSimulation

// MW: the output below which the relay picks up
export const ReversePowerPickup: number = -CstTurbine.ReversePowerPickupShare * motoringPowerMW

// Half a tick of slack, so a delay that is a whole number of ticks is reached on that tick despite the float sum
const isPast = (time: number, delay: number): boolean => time >= delay - CstSimulation.DeltaTime / 2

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
  if (!pickedUp) return { ...turbine, sequentialReversePowerTime: 0, backupReversePowerTime: 0 }
  const { DeltaTime } = CstSimulation
  const timed: TurbineState = {
    ...turbine,
    sequentialReversePowerTime: turbine.turbineTripped ? turbine.sequentialReversePowerTime + DeltaTime : 0,
    backupReversePowerTime: turbine.backupReversePowerTime + DeltaTime,
  }
  if (!controlPower) return timed
  const sequential: boolean = turbine.turbineTripped && isPast(timed.sequentialReversePowerTime, CstTurbine.ReversePowerSequentialDelay)
  const backup: boolean = isPast(timed.backupReversePowerTime, CstTurbine.ReversePowerBackupDelay)
  if (!sequential && !backup) return timed
  const tripped: TurbineState = backup && !turbine.turbineTripped ? { ...timed, ...turbineTrip } : timed
  return { ...openGeneratorBreaker(tripped), sequentialReversePowerTime: 0, backupReversePowerTime: 0, reversePowerTripped: true }
}
