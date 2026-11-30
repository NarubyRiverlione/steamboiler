# Headless scenario runner

Drives the real simulation core (`powerPlantReducer`, `SIMULATE_TICK` plus operator actions) from Node, so a full startup runs in milliseconds and ends in a chart or an `expect` instead of minutes of gauge-watching. Scenarios dispatch the same actions as the UI, so they guard the manual-control path too. Built in #3–#7.

Workflow:

```
edit const.ts  →  pnpm sim <scenario>  →  open the newest sim/reports/*.html  →  compare curves
```

## Usage

`pnpm sim [scenario]` (default `bypass-loop`; writes
`sim/reports/<scenario>-<timestamp>.csv` and `.html`, git-ignored) runs a named scenario through `powerPlantReducer`
(`SIMULATE_TICK` + operator actions) and writes sampled boiler/turbine/condenser state as CSV plus
a self-contained HTML report in ~50 ms wall. Code: `sim/scenario.ts` (`Scenario`, `runScenario`,
`runScenarioWithLifts`, `firstTimeWhere` for assertions), `sim/csv.ts` (`toCsv`; the speed mode is the column `turbine_speedMode`: 0 Free, 1 Ramp up, 2 Hold, 3 Synchronised; the columns `auxiliaryLoad` and `netOutput` in MW, #140, and `upsCharge` in percent, #143), `sim/report.ts` (`toReportHtml`; the
panel list is the `panels` array), `sim/scenarios/` (one file per scenario, registered in
`index.ts`), `sim/run.ts` (CLI). A scenario's `initial` state is the cold plant from
`makeInitialState()` in `src/context/PowerPlantReducer.ts` (35% drum; the UI starts from `makeUiStartState()`, the same plant with a 40% drum, ADR 0018), or a snapshot
(see **State snapshots**). `tsx` is a dev dependency only.

## Report

The report is hand-rolled SVG (no CDN, opens offline). Hovering any panel moves a synced
crosshair across all panels. Clicking a chart, pressing `L` or flipping the header's **Lock cursor**
switch freezes the crosshair and readouts so you can scroll to other panels; flip the switch or press `L` to
unlock. Dashed lines mark operator actions and shaded bands mark relief valve
lifts, which are also listed with open and close time and vented mass. A panel with a `limit` draws it as a red
dashed line and keeps it on the axis: the Boiler **Heating rate** chart (K/h) shows the 100 K/h
heating-rate limit. Lifts are recorded per tick
(`runScenarioWithLifts`, `trackLifts`), so a lift shorter than the sample interval still shows. The grid frequency nadir (#208) is tracked per tick the same way (`trackNadir`) and stated under the header with its time. On a headless machine,
`pnpm sim:serve` serves it on `0.0.0.0:4174` (`PORT` to override) and prints the LAN URLs; the
file is re-read per request, so re-run `pnpm sim` and refresh. `pnpm sim:view` does both.

Panels are grouped Boiler, Turbine, Condenser, Hotwell, Deaerator and Loop (the list is the `panels` array in
`sim/report.ts`). The **Turbine** speed row reads RPM, Frequency (the generator's, derived from rpm, and the grid's, #208), RoCoF over 500 ms (#208), Electric output with the load reference beside it (#201; the output below zero while motoring). The **Turbine** steam flow panel uses semantic colours (bypass red, turbine
green, total blue); every other flow chart is one hue per chart. The **Loop** group's water
inventory shows a total that should stay flat
(boundary flows undone). The water
invariant counts makeup, reject, drain and vent as boundary flows via the totalizers `makeupTotal`,
`rejectTotal`, `drainedTotal` and `ventedTotal`, so they are not flagged as created or lost water.
A panel with `span: 3` (the Loop chart) stretches across three grid columns on wide viewports.

## Scenarios

Scenarios (`pnpm sim <name>`), defined and classed in [testing.md](testing.md). Golden path scenarios run the plant as meant; edge scenarios cross one limit. Golden `turbine-sync` and `turbine-load` and the edge scenarios start from a committed snapshot.

| Scenario | Class | Starts from | Goal |
| --- | --- | --- | --- |
| `bypass-loop` | golden | cold | cold start with the gas ramped at the heating-rate limit (`rampedLoopOperator`: the gas follows the smoothed rate, `steerHeatingRate`, whenever the pressure is below the working band, #103), bypass only; the main steam valve stays shut during heat-up (35% cold fill expands to 50%, ADR 0018) and opens at working pressure (163 bar, 21 995 s = 6.1 h); the bypass is a fixed 6% (10% before #113: the superheater and its spray take about 80 MW at 20 kg/s), and that steam draw (and the Return it brings back) pulls the pressure down to ~80 bar at 22 300 s while the gas, still limited by the rate, catches up; pressure is back at 163 bar at 25 800 s, then gas holds 165 ± 2 bar, with boiler level at 50% and the hotwell at 70% (#19, #43). The heating-rate alarm never rises (peak 81 K/h). Runs 32 400 s (9 h): the loop settles after about 600 s, no relief lift, no reject (see feedwater-loop.md). Oil pump on at 0, the gear on at 20 s and the gland steam at 21 s (`glandSteamUp`); the gear stays engaged, so the snapshot has the oil on, the rotor on the gear at 3 rpm and the gland steam on (#147). Source of the `bypass-loop` snapshot |
| `turbine-runup` | golden | cold | two phases (`startupOperator`). Build pressure: the gas follows the heating rate (`steerHeatingRate`, #103) from cold to working pressure, the main steam valve opens at 163 bar (21 995 s, ADR 0018) with the bypass cracked to 5% (the turbine valve stays shut: a 5% turbine crack at working pressure passes 10 kg/s against ~4.3 kg/s of no-load flow and would spin the rotor past `MaxRPM`); the steam draw pulls the pressure down to ~97 bar at 22 260 s and the gas, still following the rate, brings it back to 163 bar at 24 825 s. Pressure hold and run-up: from then gas becomes the throttle (`PressureHoldSettings`) with the holds of `loopOperator`, the boiler level hold runs from the moment the valve opens, nothing is rejected and the hotwell stays at 50–70%, and the operator takes Ramp up through 500, 1500, 2500 and 3000 rpm (from Free it selects 500 and starts Ramp up; each time Hold engages it selects the next point, so Hold lasts one tick at 500, 1500 and 2500 and only shows in a per-tick run). The reference moves at 50 rpm/min and the speed tracks it within 0.4 rpm; the run-up takes 60 min and Hold engages at 3000 rpm at ~28 430 s (7.9 h). The run ends after a 600 s settling time (`StartupSettings.SettlingTime`, the window turbine-sync judges; the scenario has no stop condition, so `Duration` is 29 800 s): Hold at 3000 ± 2 rpm, pressure 165 ± 2 bar, steam out matches steam generated within 5%, breaker open, no heating-rate alarm (peak 81 K/h). The start-up order is pinned by goal checks (#148): the oil pump (0 s) builds the header past the permissive, then the gear takes the rotor (20 s), the gland steam goes on (21 s), the SJAE and air pump draw the vacuum to the design band (51 mbar, ~9 000 s), then the turbine valve opens (22 570 s) on the engaged gear, which throws itself out above 20 rpm; there is no disengage step. The oil pump, the gear and the gland steam go on at the start like in `bypass-loop`; the Ramp up PID opens the valve on the gear and the gear throws itself out above 20 rpm (#147). Source of the `turbine-runup` snapshot |
| `turbine-sync` | golden | `turbine-runup` | starts in Hold at 3000 rpm (no mode toggle in the scenario), the operator turns the auto-sync switch on at the first tick (#203): it aims the speed at 3003 rpm, closes the breaker in the slip window at 0 MW, which enters Synchronised (#135), and turns itself off; the grid then holds the speed at 3000 rpm and the MW controller holds 0 MW (#201); over the last 600 s the breaker stays closed. Per tick the breaker closes once and never reopens. The test also engages Hold from Free at ±5 rpm (the scenario itself starts settled): the valve never shuts and the speed stays within 3000 ± 10 rpm (#63) |
| `turbine-load` | golden | `turbine-sync` | the operator shuts the bypass and sets the load setpoint to 125 MW at t = 0 (#71, #14; rated output, 152.4 MW since #113, is out of reach, #82); the load reference climbs at 3% of rated per minute, the MW controller follows it about 1 MW behind (within 5 MW, measured 3.4 at most, #201), and the gas ceiling is full gas; the grid holds the speed at exactly 3000 rpm and the breaker never opens; over the last 600 s the output is 125 ± 0.5 MW, pressure is 165 ± 2 bar, boiler and hotwell levels hold their operator bands, the breaker stays closed and the relief valve never lifts (the former `steady-state` idea, #38) |
| `relief-lift` | edge | cold | full gas with everything closed until the relief valve lifts (~269 s since #113, ~259 s before; the deaerator draws let-down steam, #119), then gas off at 250 s: one lift, 178 → 171 bar, then cooldown (the #46 expected failure no longer fires with the 35% cold fill; the steam density kink itself is still tracked in #46); full gas is far past the heating-rate limit, so the alarm is expected here (#103) |
| `spray-stuck-closed` | edge | `turbine-sync` snapshot, as `turbine-load` | load to 125 MW as in `turbine-load`; at 2400 s the attemperator goes to Manual at 0% (a stuck valve): the steam climbs from 540 °C to about 558 °C, the high steam temperature alarm (555 °C) fires, nothing trips and the plant stays inside its limits (sync speed, pressure under the relief valve, steam inside the table) (#113, ADR 0044) |
| `hotwell-high` | edge | `bypass-loop` | makeup forced open, reject shut: the level reaches 95% (`HotwellHighHigh`), the clamp forces the reject open, no overflow |
| `hotwell-low` | edge | `bypass-loop` | makeup shut and reject forced open (a closed loop never drains by itself): the condensation pump trips as the level crosses 10% (`HotwellLowLow`) |
| `boiler-low` | edge | cold | full gas for an hour with everything closed: the heating-rate alarm comes on at once and stays on, as expected for full gas against the 100 K/h limit (peak ≈ 103 K/min, #103), the relief valve lifts at ~259 s and holds the pressure below design (peak ≈ 178.1 bar, 356.1 °C), until the burner trips at ~289 s with ~19.8 m³ left (the deaerator warm-up delays all three, #119; its let-down valve shuts with the trip) (ADR 0017); the boiler never runs dry |
| `deaerator-high` | edge | `bypass-loop` snapshot | feed pump forced shut, makeup forced open and the loop operator's feed pump, condensation pump and hotwell holds taken away; the condensation pump stays shut until the hotwell is 90% full, then is held open: the level climbs through the 75% warning to the 85% high-high trip at about 250 s, the pump valve goes shut for good and the level settles at 88.5% from the steam still condensing in (#129, ADR 0045) |
| `boiler-high` | edge | bypass-loop snapshot | the feed pump forced fully open with the loop operator's pump hold taken away: the level climbs from 50% through the 65% alarm to the 70% high-high trip at 68 s (70.0%), the pump valve goes shut for good and the level falls back; the burner never trips, the boiler never nears full (#62, ADR 0041) |
| `return-stop` | edge | bypass-loop snapshot | full gas and the bypass 50% open (70% before #113, when full gas made 192 kg/s instead of 134), the feed pump shuts at 45 s: the economizer recovers nothing and the cold feed no longer costs heat, so pressure rises (from 159 to the relief opening in about 40 s) and the relief valve keeps it at or below 178 bar plus one tick (#87, #74). The burner trips on low level later |
| `heat-up` | edge | cold | cold → working pressure (165 bar) with everything closed except the heat-up feed hold (`holdHeatUpLevel`, needed since the 50% deaerator fill draws more steam: without it the burner trips on low level at 19 680 s), the operator ramping the gas at the heating-rate limit (`rampOperator`): reaches 165 bar at ~21 830 s (6.1 h, runs 7 h of plant time, about 8 s of wall time), smoothed rate peaks at 80 K/h, no alarm; knob fully down at 165 bar, the gas ramps off in about 7 s |
| `low-pressure-close` | edge | `turbine-runup` | gas off and bypass fully open with the turbine in Hold at 3000 rpm, the generator breaker open (from the sync the reverse power backup stage would trip the turbine first, at about 18 bar, #202): the hotwell reaches 95% so its clamp forces the reject open, and at ~334 s the first tick starting at or below 10 bar closes the main steam valve and trips the turbine, under vacuum, so the trip can only be the closure; no steam leaves through either valve after that (ADR 0026). The burner does not trip. The draw flashes water with the gas off, which the invariant "natural cooldown steam comes from stored heat" accepts (#58) |
| `max-output` | edge | `turbine-sync` | bypass shut (a delta of −1; it was a no-op before #74), load setpoint to `LoadSetpointLimit` at t = 0, gas ceiling full gas (#84). The gas is the limit (#74): the load reference climbs at the load rate, full gas is reached at about 147 MW and 135 kg/s (about 1950 s) at the pressure target; the MW controller keeps opening the valve until it is fully open at about 162 MW (about 2230 s, off the stored heat), then the pressure slides to about 115 bar and settles there, where full gas carries about 144 MW (143 to 146) sustained. The grid holds the speed and the breaker stays closed; the relief valve never lifts (#201; before it the breaker opened on the speed sag at about 166 MW) |
| `lube-oil-trip` | edge | `bypass-loop` snapshot, stopped rotor off the gear, oil empty (`withStoppedRotor`) | oil pump on at 0 s (header builds to about 1 bar), the gear on at 20 s, Ramp up to 500 rpm at 60 s, pump off at 300 s: the header decays through 0.4 bar at about 318 s and the running turbine trips; a reset at 400 s is refused (no oil), the pump restarts at 410 s and the reset at 430 s clears the trip (#145, ADR 0050) |
| `turning-gear` | edge | `bypass-loop` snapshot | the hand disengage at 0 s stops the rotor and the gland steam goes off with it; a manual valve opening at 5 s and the gland steam at 10 s are refused on the stopped rotor; engage at 20 s holds the rotor at 3 rpm, the gland steam is admitted at 30 s, Ramp up selected at 35 s: the PID opens the valve on the gear, the steam rolls the rotor and the gear throws itself out above 20 rpm with the gland steam still on (#146, #147, ADR 0051) |
| `gland-seal` | edge | `bypass-loop` snapshot, stopped rotor off the gear (`withStoppedRotor`) | glands unsealed, air pump off, 100 mbar of air at the start: the gland steam asked for at 10 s is refused (rotor stopped, gear out), the gear goes on at 20 s, the SJAE alone stalls the vacuum at about 150 mbar (0.14 kg/s open leak, #165), the gland steam goes on at 2500 s and the vacuum draws down to about 30.5 mbar (#147, ADR 0047) |
| `start-up-order` | edge | `bypass-loop` snapshot, stopped rotor off the gear (`withStoppedRotor`), loop operator | the wrong order, outcome only: the turbine valve at 5 s (no oil, gear out) and at 40 s (oil up, gear out) and the gland steam at 10 s (stopped rotor) are all refused; then the oil (20 s), the gear (60 s), the gland steam (61 s) and Ramp up (70 s) roll the rotor, the gear throws itself out above 20 rpm with the gland steam on (#148, ADR 0047, ADR 0050, ADR 0051). The per-ticket scenarios `lube-oil-trip`, `turning-gear` and `gland-seal` pin each refusal in detail |
| `vacuum-loss` | edge | `turbine-sync` | pump and SJAE off with the shell started a few minutes short of the vacuum limit (the sourced in-leakage needs hours from the design vacuum, ADR 0035): the air builds up at exactly the in-leakage rate, the pressure passes 327 mbar and the turbine trips on the vacuum limit (#91, #109); on the grid at no load, so reverse power opens the breaker about 3 s later (#202) |
| `sjae-closed-load` | edge | `turbine-sync` | the `turbine-load` plant with the SJAE valve closed and the air extraction pump running: 125 MW is carried, the air stays a trace, the vacuum holds near the design vacuum and the turbine never trips (#91, #109) |
| `seal-water-steady` | edge | `turbine-sync` snapshot | the air pump runs for 2 h with the seal water cooler working: the seal water settles at about 19.5 °C, under the 40 °C warning, the pump never trips (#166) |
| `seal-water-trip` | edge | `turbine-sync` snapshot with `sealWaterCoolerOn` off | the cooler is lost: the seal water passes the 40 °C warning at about 780 s and the pump trips on cavitation at 55 °C at about 1350 s; the SJAE holds the vacuum (peak 31 mbar) and the turbine does not trip (#166) |
| `deaerator-vent-closed` | edge | cold | the `bypass-loop` start with the deaerator start-up vent never opened (`loopOperatorWithoutVent`): the 88 kg of air stay (timings in this row are from the 38% deaerator fill and not measured again), the pressure runs ahead of saturation, the 4 bar relief valve lifts once at about 475 s (about 90 kg of steam lost, over half of the air gone with it) and the vessel is hot at 490 s at 3.7 bar; the warning flag is on, no damage (#120) |
| `island-start` | edge | every source dead: Aux→Vital and Vital→Safety open, battery feeding, EMY selector AUTO | the pumps are asked for at 0 s on a dead bus (condensation 10%, recirculation, air extraction, lube oil): nothing flows and the header stays at 0; a RUN of the big diesel at 2 s does nothing (the Vital bus is dead, no cooling power); the EMY diesel starts by itself and closes onto the Vital bus after 10 s; a Vital→Safety close at 30 s is refused (warm-up) and at 72 s it closes (60 s warm-up); the big diesel starts at 75 s, a diesel breaker close at 80 s is refused (still starting) and at 90 s it closes onto the dead Auxiliary bus (the loop operator closes no breaker; #143, #169, #199): the pumps deliver at the set positions, the header builds, the auxiliary load peaks at 1.99 MW (sizes the big diesel); Aux→Vital closes at 95 s (the EMY breaker opens on that tick) and the EMY selector goes to OFF at 100 s. Run it with `pnpm sim island-start` |
| `diesel-overload` | edge | cold, grid supply breaker open, the EMY diesel feeds the Vital bus (cooling power, #199) | the diesel starts at 0 s and its breaker closes onto the dead bus at 15 s; the feed and recirculation pumps are opened at 30 s past the rating: the diesel breaker opens on that tick, the diesel keeps running and the bus is dead; a reclose at 40 s with the load unchanged opens it again (#169, ADR 0053) |
| `house-load-hold` | edge | `turbine-sync` snapshot | 2 MW load (the MW controller has it within 0.3 MW at the transfer, #201), the unit aux breaker closes at 40 s (the grid supply opens with it) and the generator breaker opens at 60 s: the island, the output equals the auxiliary load, the setpoint is 0 and the pumps keep running (#182, #189, ADR 0053). Run it with `pnpm sim house-load-hold` |
| `load-rejection` | edge | `turbine-sync` snapshot | load to 100 MW, the unit aux breaker closes at 1450 s and the generator breaker opens at 1500 s: the speed leaves the window upwards on the first tick, the unit aux breaker opens (Synchronised ends in Hold at 3000 rpm) and the bus is dead; the overspeed trip does not act, the vacuum trip does (#182, #189, #201) |
| `full-load-rejection` | edge | `turbine-sync`, as `turbine-load` | the `turbine-load` run to 125 MW, then at 2500 s the generator breaker opens by hand with the grid supply feeding the bus (#201, ADR 0040): Synchronised ends in Hold at 3000 rpm, the speed peaks at 3093 rpm (103.1%) and is back within ±2 rpm in 7.5 s, no overspeed trip. No bypass (fully open it dumps 200 kg/s into the condenser and trips the turbine on the vacuum limit), so the relief valve takes the steam (178 bar at most); the venting drains the drum and the burner trips on the low-low level about 110 s after the rejection, recorded, not a goal |
| `house-load-short` | edge | `turbine-sync` snapshot | as `house-load-hold`, with the main steam valve shut as the generator breaker opens: the speed falls out of the window, the unit aux breaker opens and the bus is dead (#182, #189) |
| `unit-aux-transfer` | edge | `turbine-sync` snapshot | 20 MW load, the unit aux breaker closes at 30 s and the grid supply breaker closes again at 120 s: the bus is never dead, the two breakers are never closed together and the pumps never stop (#189, ADR 0053) |
| `vacuum-trip-load` | edge | `turbine-load` run | at 125 MW the cooling water valve shuts at 2500 s: the shell loses its vacuum and the turbine trips with the breaker closed; the generator motors (about −5 MW) on the held speed and the sequential stage of reverse power opens the breaker 3.0 to 3.5 s after the trip; the shaft never passes 3000 rpm and coasts down (#202, ADR 0027) |
| `reverse-power-backup` | edge | `turbine-sync` snapshot | the main steam valve shut by hand at 10 s while synchronised: nothing trips, the generator motors, and the backup stage trips the turbine and opens the breaker 20 s later (#202) |
| `short-of-gas` | edge | `turbine-load` run | at 125 MW the gas goes fully down at 2500 s and stays there: the MW controller opens the valve fully, the pressure slides to the 10 bar closure (about 2941 s), which trips the turbine on the grid, and the sequential stage opens the breaker about 3 s later; no overspeed (#202, ADR 0026) |
| `safety-bus-dead-trip` | edge | `turbine-sync` snapshot, UPS at 0% | Vital→Safety opened at 0 s, so the Safety bus is dead while the Vital bus lives; the oil pump stops at 10 s and the turbine trips on low oil, but with no control power the relay cannot open the breaker: the generator motors to the end (#202, ADR 0055) |
| `deaerator-vent-open` | edge | cold | the same start with the vent opened at t=0 and left open (`loopOperatorLeavingVentOpen`): the air is out at 390 s, then steam leaves at up to 20 kg/s (6.2 t); the vessel peaks at 123 °C, the boiler's burner trips on low level at 530 s and the vessel falls back to 100 °C at 1 bar; the open-with-no-air flag is on from 390 s (#120) |
| `grid-plant-trip` | edge | `turbine-sync` snapshot | the `turbine-load` run to 125 MW, then at 2400 s the generator breaker opens: the rest of the grid answers (droop, then the secondary control) and uses its headroom (#209). Reports the RoCoF (−0.57 Hz/s over 500 ms), the nadir (48.82 Hz at 3.1 s), the time back inside ±0.2 Hz (40 s) and the steady frequency (50.00 Hz after about 8 minutes) |
| `grid-demand-step` | edge | `turbine-sync` snapshot | load 125 MW, then the town demand steps +60 MW at 2400 s (inside the spare: restored to 50 Hz) and +100 MW at 3000 s (past it: the rest of the grid sits at its ceiling and the frequency settles near 48.4 Hz); the step is a scripted `GRID_DEMAND_STEP` (#209) |
| `turbine-overspeed` | edge | `turbine-sync` | breaker opened and Free at t = 0, the turbine valve opened a further 30% at 10 s: the unloaded rotor accelerates and the turbine trips at `MaxRPM` (valve 0, Free, `turbineTripped`), the peak at most a tick or two above it, then the speed falls and the pressure stays under the design pressure (#72, ADR 0040) |
| `turbine-trip` | edge | `turbine-sync` | the `turbine-load` run to 125 MW, then at 2500 s the breaker opens (Hold at 3000 rpm; the speed mode is locked while it is closed, #135, and the MW controller refuses hand valve steps, #201) and the mode goes to Free, the turbine valve slams shut and the bypass opens fully to dump the steam (#88). The turbine takes no steam, so the extraction heater loses its tap at once: extraction and tap pressure are 0 and the Return reaches the economizer at the hotwell temperature. The cold Return costs heat and the pressure falls to about 136 bar at full gas, under the design pressure all the way |

The other cold starts (`bypass-loop`, `turbine-runup`, `boiler-low`, `relief-lift`, `heat-up`, and everything built on `loopOperator`) open the deaerator start-up vent at t=0 and close it when the safe-to-close lamp lights (`startUpVent` in `sim/scenarios/steps.ts`); snapshot starts have no air and leave the vent alone. In `bypass-loop` the lamp lights at 11 500 s and the vessel is hot at 12 557 s, at the heating-rate limit's pace (#120, #103).

`sim/golden/exhaust-split.test.ts` runs no named scenario: from the `bypass-loop` snapshot it puts the same 25% on the bypass and on the turbine valve for 120 s, and checks the wetter exhaust gives a lower condenser pressure than bypass steam and that all of the intake reaches the hotwell on either path (#81, #91).

The turbine valve only opens under the vacuum limit, and above it an open valve closes in a turbine
trip (ADR 0003). So the turbine scenarios hold the vacuum: `airPumpOn` starts the air extraction pump at
t=0 (under the limit within seconds), and `openMainSteamActions` enables the SJAE and opens its valve when the operator opens the main steam valve at working pressure
(the SJAE also switches itself off below main-steam-valve pressure), opens the
recirculation pump so the exhaust condenses, and opens the condensation pump just far enough to
return the condensate without emptying the 20 °C hotwell into the boiler. A scenario test checks,
every tick, that no turbine trip happens. The condensation pump follows the turbine valve by hand;
there is no level control. Use `bypass-loop` for the controlled loop.

## Operator hook

A scenario's optional `operator(state, time)` is a feedback hook called every tick after the timed
actions; its actions go through `powerPlantReducer` like any other. It must decide from state and
time alone so runs stay reproducible. `sim/scenarios/heat-up.ts` has `rampOperator`: once a second it
turns the gas knob to raise the gas 4 L/s over the next second while the smoothed heating rate is under 60% of the limit (60 K/h, a margin under the 100 K/h
limit: the readout lags 30 s and the deaerator let-down valve closes within 0.3 s when the deaerator reaches its 3 bar setpoint, about 8888 s at 90%, which jumps the rate, #130) and to lower it 30 L/s above (backing off is quicker than creeping up), and turns the knob fully down at 165 bar.
The gas is a rate command ([ADR 0033](../adr/0033-gas-is-a-rate-knob.md)), so a scenario never sets a gas value:
`sim/scenarios/gas.ts` has `setGasCommand` (a timed action) and `steerGas` (the operator's hand on the knob: the command that reaches a target gas in N seconds, full deflection for 0 or the maximum so the clamp hits it exactly).
`sim/scenarios/loop-operator.ts` is the other (it never resets a trip, [ADR 0043](../adr/0043-trip-reset.md): a scenario that needs the plant back sends an explicit `RESET_TRIP`): it starts
steam (gas back from full to `StartGas` from 120 bar on, main steam valve, bypass at its fixed 6% (10% before #113), condensation pump and feed pump start positions, SJAE restart),
nudges the gas toward the working pressure (`sim/scenarios/pressure-hold.ts`, shared with `turbine-runup`),
the feed pump toward the boiler level target, the condensation pump toward the deaerator level target (#112) and cooling water against condenser steam once a second, and sets makeup and reject in
proportion to the distance outside the hotwell band: makeup below 55%, reject above 80% (the reject edge sits above the gauge's 75% band, ADR 0037). Operator actions are not drawn as dashed lines in the report; the
valve panels in each group show the positions instead. Operator settings, not plant physics: gas step 20 L/s per second (a turn of the knob) and valve nudge 0.02 per adjustment, fast enough that `bypass-loop` stays under the relief setpoint and inside the boiler level band with the condenser on its real energy balance. Loop targets: [feedwater-loop.md](../plant/feedwater-loop.md).

## Tests

Layers, goal checks and the definition of done: [testing.md](testing.md). Goal checks live in `sim/golden/` and `sim/edge/`, one file per scenario, `<class>/<name>.test.ts`. `sim/invariants.ts` holds the physical invariants
(no NaN, design pressure and temperature, water within capacity, condensation pump return and feed pump delivery within
pump capacity, water never created or lost, natural cooldown never heats and its steam comes from stored heat) and the golden-only ones (no hotwell
or boiler level alarm, no high-high trip). `runChecked` in `sim/scenario-checks.ts` runs a scenario once in its own file and checks every invariant on that run, one test per pair; the file's goal checks use the same run. A pair that fails today is in its
`expectedFailures` table as a `test.fails` naming the fixing ticket; when that ticket lands the test
turns red, so remove the entry to make the pair a guard. `sim/invariants.test.ts` checks each invariant on hand-built samples (unit).

**Premise of "natural cooldown steam comes from stored heat" (#58).** With the gas off, a flash is not generation: it
takes its latent heat from the water and the steel, and a steam draw or a contracting full drum flashes water legitimately.
What cannot happen is steam made from nothing, so at every sample pair with the gas off the flash power
(`deltaSteamMass × latent heat`) must not exceed the cooling power of the water and metal (`(m·cp + metal) × ΔT / Δt`)
plus what a Return hotter than the boiler brings. The check allows 3% for comparing a per-tick flash with a cooling
averaged over the 1 s sample interval (the worst measured is 1%). It holds from the first second of the cooldown, so there is
no grace period.

### Time limits

The golden gate (`pnpm test:sim:golden`) takes about 40 s wall on a 6-core machine with the real heating-rate limit (#103; it was about 55 s on slower hardware before, when the cold starts took minutes of plant time): the cold starts now run 8 to 9 h of plant time, about 10 s each, so no scenario starts from a snapshot for speed's sake.

`sim/perf/runtime.test.ts` has a wall-clock guard: one simulated hour (`heatUp`, 3600 s, `sampleEvery: 10`) must
finish within 15 s. It is its own opt-in layer (`pnpm test:perf`, [ADR 0023](../adr/0023-runner-speed-guard-is-opt-in.md)), outside the `dev` gate.

Measured on a Mac, one simulated hour: 0.37 s under `tsx`, 0.5 s under Vitest, 1.4 s under Vitest with coverage. Vitest adds to `tsx` because it rewrites imports so that every read of an imported binding is a getter call, so a hot loop over an imported table pays for it; `bracket` in `src/utils/steamTable.ts` reads `steamTable` into a local once. Before `bracket` became a binary search (#73) the same run took 2.9 s and 7 s, nearly all of it scanning the steam table: each tick can run a 40-step bisection, and each step does three table lookups.

The 15 s limit dates from that slower code, on an i7-10710U (15 W laptop CPU). The vitest `testTimeout` in `vite.config.ts` is 30 s, for long scenarios under coverage.

## Water drift

The water is held as kg ([ADR 0007](../adr/0007-water-state-is-mass-in-kg.md)), so the loop conserves it to floating-point rounding. Measured over all scenarios at 1 s sampling (`loopWater`, which undoes makeup, reject, drain and vent):

| | Worst case | Limit in `sim/invariants.ts` |
|---|---|---|
| Water created, fraction of start mass | 3.7e-15 after 5800 s (`turbine-runup`, re-measured in #70 after its run was shortened; the other scenarios were not re-measured, the 1.9e-12 of the old 14000 s run was the worst before) | `MassCreatedLimit` = 1e-12 per 1800 s of sim time, 1e-12 minimum: the rounding adds up tick by tick |
| Water lost with no steam out, fraction of start mass | 2.3e-14 (`heat-up`) | `MassLostFixed` = 1e-13 |
| Water lost per kg of steam out of the boiler | 5.1e-12 (`bypass-loop`) | `MassLostPerSteamOut` = 2e-11 |

The slack above the measured drift (a factor of 3 to 4, 4 at the end of the 14000 s run) covers rounding in the sums only; before #34 the limits were 0.1%, 0.1% and 2%, which hid the 1.13–1.4 L-per-kg error. Never loosen a limit to make a test pass: re-measure and explain.

## State snapshots

A snapshot is a full `PowerPlantState` (gas knob reset to the centre by `withNeutralGas`, so a preset holds the gas) as plain JSON in `sim/snapshots/<name>.json`,
committed. A scenario starts from one with `initial: loadSnapshot("<name>")` (`sim/snapshot.ts`);
the loader compares the file with the shape of `makeInitialState()` and throws on missing or extra
keys or a wrong type, so a snapshot from an older state shape fails loudly instead of running.

- `pnpm sim <scenario> --snapshot <name>` writes the run's final state to
  `sim/snapshots/<name>.json` (ad hoc).
- Committed snapshots are listed in `sim/snapshot-sources.ts` (as loaders, in order) with the scenario whose final state
  they are; `pnpm sim:snapshots` regenerates them all. The source's test file (through `runChecked`) fails when a committed
  file no longer matches a fresh run of its source, so after a physics or state change: run
  `pnpm sim:snapshots`, look at the diff, commit. The comparison is tolerant ([ADR 0020](../adr/0020-snapshots-compare-with-tolerance.md)):
  numbers match within a relative 1e-6 (absolute 1e-12 near 0, `valueErrors` in `sim/snapshot.ts`), so last-digit
  noise between machines or Node versions passes and a failure names the field path; shape, strings and booleans stay exact.
  A physics change smaller than 1e-6 relative is not caught here, the scenario goal checks cover that.
- Sources: `turbine-runup` (for `turbine-sync`), `turbine-sync` (for `turbine-load`) and `bypass-loop` (for the edge set). A source starts from cold or from an earlier source; `pnpm sim:snapshots` loads each source only after the one before it is saved (the registry holds loaders, `sim/snapshot-writer.ts`), so a chained one loads the fresh file in a single run ([ADR 0022](../adr/0022-electric-output-from-enthalpy-drop.md)).

The UI Presets popup (#24) loads Cold & dark, Hot standby (`bypass-loop`) and At pressure (`turbine-runup`) from these snapshots; the app itself starts cold.

## Pitfalls

- Scenario actions are timed, not conditional: an action the reducer refuses (e.g.
  `TOGGLE_MAIN_STEAM_VALVE` below 10 bar) is silently a no-op. Assert the effect in tests.
