/**
 * Pure logic behind the Milestones section on top of ROADMAP.md: groups the GitHub milestones into
 * ladders by their title (`<Theme> M<n> <name>`, `<Theme> side track: <name>`, docs/agents/milestone-planning.md),
 * derives each rung's status from its ticket counts and lists the proposed epics from their ADRs.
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

type Rung = Milestone & { ladder: string; rung: string; name: string; order: number }

const RUNG = /^(.+?) M(\d+) (.+)$/
const SIDE_TRACK = /^(.+?) side track: (.+)$/

// Rungs sort by number; side tracks come after every rung; a title off the pattern is a ladder of its own.
export function parseRung(m: Milestone): Rung {
  const rung = RUNG.exec(m.title)
  if (rung) return { ...m, ladder: rung[1], rung: `M${rung[2]}`, name: rung[3], order: Number(rung[2]) }
  const side = SIDE_TRACK.exec(m.title)
  if (side) return { ...m, ladder: side[1], rung: "side track", name: side[2], order: 1000 + m.number }
  return { ...m, ladder: m.title, rung: "—", name: m.title, order: 0 }
}

export const isDone = (m: Milestone) => m.state === "closed" || (m.open === 0 && m.closed > 0)

export function milestoneStatus(m: Milestone): string {
  if (isDone(m)) return "✔ done"
  if (m.closed > 0) return "◐ in progress"
  if (m.open > 0) return "○ drafted"
  return "· not drafted"
}

// The ladder's ADR is the first one named in a rung description.
const adrOf = (rungs: Rung[]) =>
  rungs.map((r) => /ADR (\d{4})/.exec(r.description)?.[1]).find((n) => n !== undefined)

export function laddersOf(milestones: Milestone[]): Rung[][] {
  const ladders = new Map<string, Rung[]>()
  const byNumber = [...milestones].sort((a, b) => a.number - b.number)
  for (const r of byNumber.map(parseRung)) ladders.set(r.ladder, [...(ladders.get(r.ladder) ?? []), r])
  return [...ladders.values()].map((rungs) => rungs.sort((a, b) => a.order - b.order))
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

  const ladderSection = (rungs: Rung[]) => {
    const adr = adrOf(rungs)
    const next = rungs.find((r) => r.rung.startsWith("M") && !isDone(r))
    const row = (r: Rung) =>
      `| ${r.rung} | [${r.name}](${r.url}) | ${milestoneStatus(r)}${r === next ? " ← next" : ""} | ${String(r.closed)}/${String(r.open + r.closed)} | ${ticketLinks(r.openTickets)} |`
    return [
      `### ${rungs[0].ladder}${adr ? ` · ${adrLink(adr)}` : ""}`,
      "",
      "| Rung | Milestone | Status | Closed/total | Open tickets |",
      "| ---- | --------- | ------ | ------------ | ------------ |",
      ...rungs.map(row),
      "",
    ]
  }

  const proposed = adrs.filter((a) => a.proposed)
  const proposedSection = [
    "### Proposed, not decided",
    "",
    ...proposed.map((a) => `- ${adrLink(a.file.slice(0, 4))} ${a.title}`),
    "",
  ]

  return [
    "## Milestones",
    "",
    "Status follows the ticket counts: done when every ticket is closed, in progress when one is, drafted when it has",
    "only open tickets, not drafted without tickets. The next rung of a ladder is its first one not done.",
    "",
    ...laddersOf(milestones).flatMap(ladderSection),
    ...(proposed.length > 0 ? proposedSection : []),
  ]
}
