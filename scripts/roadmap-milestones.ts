/**
 * Pure logic behind the Milestones section on top of ROADMAP.md: groups the GitHub milestones into
 * epics by their title (`<Theme> M<n> <name>`, `<Theme> side track: <name>`, docs/agents/milestone-planning.md),
 * derives each milestone's status (done only once it is closed) and lists the proposed epics from their ADRs.
 */

export type Milestone = {
  number: number
  title: string
  description: string
  state: string
  open: number
  closed: number
  url: string
  openTickets: number[]
}

export type Adr = { file: string; title: string; proposed: boolean }

export type EpicMilestone = Milestone & { epic: string; step: string; name: string; order: number }

const STEP = /^(.+?) M(\d+) (.+)$/
const SIDE_TRACK = /^(.+?) side track: (.+)$/

// Steps sort by number; side tracks come after every step; a title off the pattern is an epic of its own.
export function parseMilestone(m: Milestone): EpicMilestone {
  const step = STEP.exec(m.title)
  if (step) return { ...m, epic: step[1], step: `M${step[2]}`, name: step[3], order: Number(step[2]) }
  const side = SIDE_TRACK.exec(m.title)
  if (side) return { ...m, epic: side[1], step: "side track", name: side[2], order: 1000 + m.number }
  return { ...m, epic: m.title, step: "—", name: m.title, order: 0 }
}

// Only closing the milestone says its work is complete: closed tickets may cover only the part drafted so far.
export const isDone = (m: Milestone) => m.state === "closed"

export function milestoneStatus(m: Milestone): string {
  if (isDone(m)) return "✔ done"
  if (m.closed > 0 && m.open === 0) return "◐ tickets closed: close the milestone or draft more"
  if (m.closed > 0) return "◐ in progress"
  if (m.open > 0) return "○ drafted"
  return "· not drafted"
}

// The epic's ADR is the first one named in a milestone description.
const adrOf = (milestones: EpicMilestone[]) =>
  milestones.map((m) => /ADR (\d{4})/.exec(m.description)?.[1]).find((n) => n !== undefined)

export function epicsOf(milestones: Milestone[]): EpicMilestone[][] {
  const epics = new Map<string, EpicMilestone[]>()
  const byNumber = [...milestones].sort((a, b) => a.number - b.number)
  for (const m of byNumber.map(parseMilestone)) epics.set(m.epic, [...(epics.get(m.epic) ?? []), m])
  return [...epics.values()].map((steps) => steps.sort((a, b) => a.order - b.order))
}

export function renderMilestones(milestones: Milestone[], adrs: Adr[], repoUrl: string): string[] {
  const adrLink = (n: string) => {
    const file = adrs.find((a) => a.file.startsWith(`${n}-`))?.file
    return file ? `[ADR ${n}](docs/adr/${file})` : `ADR ${n}`
  }
  const ticketLinks = (ns: number[]) =>
    [...ns]
      .sort((a, b) => a - b)
      .map((n) => `[#${String(n)}](${repoUrl}/issues/${String(n)})`)
      .join(" ")

  const epicSection = (steps: EpicMilestone[]) => {
    const adr = adrOf(steps)
    const next = steps.find((m) => m.step.startsWith("M") && !isDone(m))
    const row = (m: EpicMilestone) =>
      `| ${m.step} | [${m.name}](${m.url}) | ${milestoneStatus(m)}${m === next ? " ← next" : ""} | ${String(m.closed)}/${String(m.open + m.closed)} | ${ticketLinks(m.openTickets)} |`
    return [
      `### ${steps[0].epic}${adr ? ` · ${adrLink(adr)}` : ""}`,
      "",
      "| Step | Milestone | Status | Closed/total | Open tickets |",
      "| ---- | --------- | ------ | ------------ | ------------ |",
      ...steps.map(row),
      "",
    ]
  }

  const proposed = adrs.filter((a) => a.proposed)
  const proposedSection = [
    "### Proposed epics, not decided",
    "",
    ...proposed.map((a) => `- ${adrLink(a.file.slice(0, 4))} ${a.title}`),
    "",
  ]

  return [
    "## Milestones",
    "",
    "One table per epic. A milestone is done when it is closed on GitHub; otherwise the ticket counts say in progress,",
    "drafted (only open tickets) or not drafted (no tickets). The next milestone of an epic is its first one not done.",
    "",
    ...epicsOf(milestones).flatMap(epicSection),
    ...(proposed.length > 0 ? proposedSection : []),
  ]
}
