import { rankTasks } from './ranking'

// Daily Sheet Step 1 (DailySheet_Step1_Handoff_Spec.md §2.2): which tasks
// go on the printed page, in what order, and the manifest saved with each
// print so Step 2's photo check-in can map a photographed row back to the
// exact task (or subtask) that was printed there.

// How many lines fit under the Top 3's own three rows: the Top 3's open
// subtasks plus everything in "Everything else today" share this budget.
// Matches the fixed row height in print-sheet.css — change both together.
export const EXTRA_LINE_BUDGET = 12

function openSubtasks(task) {
  const list = Array.isArray(task.subtasks) ? task.subtasks : []
  return list
    .map((sub, index) => ({ sub, index }))
    .filter(({ sub }) => sub && !sub.done && String(sub.text ?? '').trim() !== '')
}

// Everything else today: not done, not already in the Top 3, and either
// planned for today or due today or earlier (overdue counts).
export function everythingElseToday(tasks, topThreeIds, today) {
  return rankTasks(
    tasks.filter((t) =>
      t.status !== 'done' &&
      !topThreeIds.has(t.id) &&
      (t.planned_date === today || (t.due_date && t.due_date <= today))
    )
  )
}

// Returns the rows to draw plus the manifest. Every row carries the label
// printed beside it (#142 or #142.1). Rows that didn't fit are still in the
// manifest with printed: false, so nothing silently disappears.
export function buildSheet({ topThree, tasks, today }) {
  const topThreeIds = new Set(topThree.map((t) => t.id))
  const others = everythingElseToday(tasks, topThreeIds, today)

  // If everything won't fit, hold back one line for "+N more in Fused".
  const wanted =
    topThree.reduce((n, t) => n + openSubtasks(t).length, 0) +
    others.reduce((n, t) => n + 1 + openSubtasks(t).length, 0)
  let budget = wanted > EXTRA_LINE_BUDGET ? EXTRA_LINE_BUDGET - 1 : EXTRA_LINE_BUDGET
  const manifest = []
  const topRows = []
  const todayRows = []
  let overflowCount = 0

  const label = (task, subIndex) => {
    if (task.short_id == null) return ''
    return subIndex == null ? `#${task.short_id}` : `#${task.short_id}.${subIndex + 1}`
  }

  const record = (section, task, subIndex, title, printed) => {
    manifest.push({
      row: manifest.length + 1,
      section,
      task_id: task.id,
      short_id: task.short_id ?? null,
      subtask_index: subIndex,
      title,
      printed,
    })
  }

  // Top 3 rows always print; their open subtasks spend the shared budget.
  for (const task of topThree) {
    topRows.push({ kind: 'task', id: task.id, label: label(task, null), title: task.title })
    record('top3', task, null, task.title, true)
    for (const { sub, index } of openSubtasks(task)) {
      const fits = budget > 0
      if (fits) {
        budget -= 1
        topRows.push({ kind: 'subtask', id: `${task.id}:${index}`, label: label(task, index), title: sub.text })
      }
      record('subtask', task, index, sub.text, fits)
    }
  }

  for (const task of others) {
    const fits = budget > 0
    if (fits) {
      budget -= 1
      todayRows.push({ kind: 'task', id: task.id, label: label(task, null), title: task.title })
    } else {
      overflowCount += 1
    }
    record('today', task, null, task.title, fits)
    for (const { sub, index } of openSubtasks(task)) {
      const subFits = fits && budget > 0
      if (subFits) {
        budget -= 1
        todayRows.push({ kind: 'subtask', id: `${task.id}:${index}`, label: label(task, index), title: sub.text })
      }
      record('subtask', task, index, sub.text, subFits)
    }
  }

  return { topRows, todayRows, overflowCount, manifest }
}

// 'MMDD' plus the first letter not already used today: A, then B for a
// reprint the same day, and so on.
export function nextSheetCode(today, usedCodes) {
  const prefix = today.slice(5, 7) + today.slice(8, 10)
  const used = new Set(usedCodes)
  for (let i = 0; i < 26; i++) {
    const code = `${prefix}-${String.fromCharCode(65 + i)}`
    if (!used.has(code)) return code
  }
  return `${prefix}-${usedCodes.length + 1}`
}

// Same quote all day (so a reprint matches), the next one tomorrow.
export function quoteForDate(quotes, today) {
  const list = (quotes ?? []).filter((q) => String(q ?? '').trim() !== '')
  if (list.length === 0) return null
  const [y, m, d] = today.split('-').map(Number)
  const dayNumber = Math.floor(Date.UTC(y, m - 1, d) / 86400000)
  return list[dayNumber % list.length]
}

// Full List search: "#142", "142" or a piece of the title.
export function matchesTaskSearch(task, query) {
  const q = query.trim().toLowerCase()
  if (!q) return true
  const numeric = q.replace(/^#/, '')
  if (/^\d+$/.test(numeric) && task.short_id != null && String(task.short_id) === numeric) return true
  return String(task.title ?? '').toLowerCase().includes(q)
}
