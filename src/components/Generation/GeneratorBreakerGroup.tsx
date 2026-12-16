/** Generator Breaker group: the breaker (a rocker `BreakerSwitch`) under its flip cover (UI state: the cover is lifted or down), the Ready to close lamp (slip in the 0 to +4 rpm window, the hand-close permissive; the reason it is blocked is the breaker's tooltip, ADR 0054), the auto-sync turn switch with its Hold at 3000 permissive lamp (#203, ADR 0027), and the turbine speed beside the breaker, so it can be closed with the speed in view. */

import { useState } from "react"
import { autoSyncRefusal, generatorBreakerCloseRefusal, isInSyncWindow } from "../../utils/turbineCalculations"
import { Display } from "../board/Display"
import { Lamp } from "../board/Lamp"
import { BreakerSwitch } from "../board/BreakerSwitch"
import { TurnSwitch } from "../board/TurnSwitch"
import type { TurbineState } from "../Turbine/types"

type GeneratorBreakerGroupProps = {
  readonly turbine: TurbineState
  readonly vitalBusLive: boolean // the auto-sync switch is fed by the Vital bus: dead, it ignores commands (#203)
  readonly onToggleBreaker: () => void
  readonly onToggleAutoSync: () => void
}

export function GeneratorBreakerGroup({ turbine, vitalBusLive, onToggleBreaker, onToggleAutoSync }: GeneratorBreakerGroupProps) {
  const { generatorBreaker, rpm, autoSync } = turbine
  const inWindow: boolean = isInSyncWindow(rpm)
  // Turning auto-sync off is always allowed; only turning it on is refused (Hold at 3000 rpm, breaker open)
  const autoRefusal: string | undefined = autoSync ? undefined : autoSyncRefusal(turbine)
  const refusal: string | undefined = generatorBreakerCloseRefusal(turbine)
  const [coverLifted, setCoverLifted] = useState<boolean>(false)
  return (
    <div className="board-group">
      <h3 className="board-group-title">Generator Breaker</h3>
      <BreakerSwitch
        label="Generator breaker"
        plate="Generator"
        rating="10.5 kV · CB-G1"
        on={generatorBreaker}
        onToggle={onToggleBreaker}
        disabled={refusal !== undefined}
        title={refusal}
        guard={{
          lifted: coverLifted,
          onToggleCover: () => {
            setCoverLifted(!coverLifted)
          },
        }}
      />
      <div className="board-readout">
        <span>Turbine speed</span>
        <Display label="Turbine speed" text={`${rpm.toFixed(0)} RPM`} widest="9999 RPM" />
      </div>
      <span className="board-readout-label">Breaker</span>
      <Lamp
        lit={inWindow}
        tone="ok"
        label="Ready to close"
        title="Lit when the slip is inside the synchronising window (0 to +4 rpm)"
      />
      <div className="board-group-row" role="group" aria-label="Auto-sync">
        <TurnSwitch
          label="Auto-sync"
          medium="power"
          offLabel="OFF"
          onLabel="AUTO"
          on={autoSync}
          onToggle={onToggleAutoSync}
          disabled={!vitalBusLive || autoRefusal !== undefined}
          title={vitalBusLive ? autoRefusal : "No Vital bus power"}
        />
      </div>
      <Lamp lit={autoSyncRefusal({ ...turbine, generatorBreaker: false }) === undefined} tone="ok" label="Hold at 3000" />
    </div>
  )
}
