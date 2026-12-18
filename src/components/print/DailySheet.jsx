import { formatLongDate, weekdayName } from '../../lib/date'

// The printed page itself (DailySheet_Step1_Handoff_Spec.md §2.3), drawn
// from already-built rows so it has no data logic of its own. Layout
// follows the design doc mock-up: notes take the wide left column, the
// blank schedule and Future Task sit on the right, and the evening review
// is three stacked one-line prompts.

const HOURS = ['7 AM', '8', '9', '10', '11', '12 PM', '1', '2', '3', '4', '5']
const NOTE_LINES = 7
const FUTURE_TASK_ROWS = 5
const REVIEW_PROMPTS = ['What I did right today', 'What I could improve', 'Highlight of the day']

function Row({ row, withFocus }) {
  return (
    <div className={row.kind === 'subtask' ? 'ds-row ds-row-sub' : 'ds-row'}>
      <span className="ds-box" />
      <span className="ds-id">{row.label}</span>
      <span className="ds-title">{row.title}</span>
      {withFocus && row.kind === 'task' && (
        <span className="ds-focus" aria-label="Focus sessions">
          <span /><span /><span />
        </span>
      )}
    </div>
  )
}

export default function DailySheet({ today, sheetCode, qrSvg, quote, topRows, todayRows, overflowCount }) {
  return (
    <article className="daily-sheet">
      <header className="ds-header">
        <div>
          <div className="ds-weekday">{weekdayName(today)}</div>
          <div className="ds-date">{formatLongDate(today)}, {today.slice(0, 4)}</div>
        </div>
        <div className="ds-header-right">
          <span className="ds-code">Sheet {sheetCode}</span>
          {/* qrcode's own SVG output for the sheet's id — generated locally, not user content */}
          <span className="ds-qr" dangerouslySetInnerHTML={{ __html: qrSvg }} />
        </div>
      </header>

      {quote && <div className="ds-quote">“{quote}”</div>}

      <div className="ds-columns">
        <div className="ds-left">
          <section>
            <h3 className="ds-heading">Top 3</h3>
            {topRows.length === 0 && <div className="ds-empty">No open tasks</div>}
            {topRows.map((row) => <Row key={row.id} row={row} withFocus />)}
          </section>

          <section>
            <h3 className="ds-heading">Everything else today</h3>
            {todayRows.map((row) => <Row key={row.id} row={row} />)}
            {overflowCount > 0 && <div className="ds-more">+{overflowCount} more in Fused</div>}
          </section>

          <section className="ds-notes">
            <h3 className="ds-heading">Notes <span className="ds-hint">write the task ID beside a note</span></h3>
            {Array.from({ length: NOTE_LINES }, (_, i) => <div key={i} className="ds-line" />)}
          </section>
        </div>

        <div className="ds-right">
          <section>
            <h3 className="ds-heading">Schedule</h3>
            {HOURS.map((h) => (
              <div key={h} className="ds-hour">
                <span className="ds-hour-label">{h}</span>
                <span className="ds-hour-line" />
              </div>
            ))}
          </section>

          <section>
            <h3 className="ds-heading">Future Task</h3>
            <div className="ds-hint ds-hint-block">new tasks you write here get added</div>
            {Array.from({ length: FUTURE_TASK_ROWS }, (_, i) => (
              <div key={i} className="ds-future">
                <span className="ds-box" />
                <span className="ds-line ds-line-inline" />
              </div>
            ))}
          </section>
        </div>
      </div>

      <section className="ds-review">
        <h3 className="ds-heading">Evening review</h3>
        {REVIEW_PROMPTS.map((p) => (
          <div key={p} className="ds-review-row">
            <span className="ds-review-label">{p}</span>
            <span className="ds-line ds-line-inline" />
          </div>
        ))}
      </section>

      <footer className="ds-legend">
        Tick or fill = done · arrow = move to tomorrow · star = Top 3 tomorrow · circles = focus sessions
      </footer>
    </article>
  )
}
