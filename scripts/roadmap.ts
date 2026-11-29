import { execFile } from "node:child_process"
import { readdir, readFile, writeFile } from "node:fs/promises"
import process from "node:process"
import { promisify } from "node:util"
import { renderRoadmap, Ticket } from "./roadmap-helpers"
import { Adr, Milestone, renderMilestones } from "./roadmap-milestones"

// usage: pnpm roadmap [ROADMAP.md]
// Reads the open issues, their blocked-by links and the milestones via `gh`, and the ADR statuses, and rewrites the roadmap.
const out = process.argv[2] ?? "ROADMAP.md"
const run = promisify(execFile)

async function gh<T>(args: string[]): Promise<T> {
  const { stdout } = await run("gh", args)
  return JSON.parse(stdout) as T
}

type Issue = { number: number; title: string; labels: { name: string }[]; milestone: { title: string } | null }
type Blocker = { number: number; state: string }

const { nameWithOwner } = await gh<{ nameWithOwner: string }>(["repo", "view", "--json", "nameWithOwner"])
const issues = await gh<Issue[]>([
  "issue",
  "list",
  "--state",
  "open",
  "--limit",
  "500",
  "--json",
  "number,title,labels,milestone",
])

const tickets: Ticket[] = await Promise.all(
  issues.map(async (issue) => {
    const blockers = await gh<Blocker[]>([
      "api",
      `repos/${nameWithOwner}/issues/${String(issue.number)}/dependencies/blocked_by`,
    ])
    return {
      number: issue.number,
      title: issue.title,
      labels: issue.labels.map((l) => l.name),
      blockedBy: blockers.filter((b) => b.state === "open").map((b) => b.number),
    }
  }),
)

type GhMilestone = {
  number: number
  title: string
  description: string | null
  state: string
  open_issues: number
  closed_issues: number
  html_url: string
}
const ghMilestones = await gh<GhMilestone[]>([
  "api",
  `repos/${nameWithOwner}/milestones?state=all&per_page=100`,
])
const milestones: Milestone[] = ghMilestones.map((m) => ({
  number: m.number,
  title: m.title,
  description: m.description ?? "",
  state: m.state,
  open: m.open_issues,
  closed: m.closed_issues,
  url: m.html_url,
  openTickets: issues.filter((i) => i.milestone?.title === m.title).map((i) => i.number),
}))

const adrDir = "docs/adr"
const adrFiles = (await readdir(adrDir)).filter((f) => /^\d{4}-.*\.md$/.test(f)).sort()
const adrs: Adr[] = await Promise.all(
  adrFiles.map(async (file) => {
    const text = await readFile(`${adrDir}/${file}`, "utf8")
    return {
      file,
      title: /^# (.+)$/m.exec(text)?.[1] ?? file,
      proposed: /^\*\*Status: proposed\.?\*\*/m.test(text),
    }
  }),
)

const repoUrl = `https://github.com/${nameWithOwner}`
const date = new Date().toISOString().slice(0, 10)
await writeFile(out, renderRoadmap(tickets, repoUrl, date, renderMilestones(milestones, adrs, repoUrl)))
console.log(`Wrote ${out} (${String(tickets.length)} open tickets)`)
