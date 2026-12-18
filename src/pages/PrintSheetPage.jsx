import { useState, useEffect, useMemo, useCallback } from 'react'
import { flushSync } from 'react-dom'
import QRCode from 'qrcode'
import { supabase } from '../lib/supabaseClient'
import { useTasks } from '../hooks/useTasks'
import { useTopThree } from '../hooks/useTopThree'
import { useSettings } from '../hooks/useSettings'
import { todayISO } from '../lib/date'
import { buildSheet, nextSheetCode, quoteForDate } from '../lib/dailySheet'
import DailySheet from '../components/print/DailySheet'
import '../styles/print-sheet.css'

const QR_OPTIONS = { type: 'svg', margin: 0, errorCorrectionLevel: 'M' }

// Print view (DailySheet_Step1_Handoff_Spec.md §2). Rendered by App.jsx
// without the sidebar, like the session flow. Pressing Print saves a
// print_sheets row first (what was on the page, for Step 2's photo
// check-in), then opens the browser's print dialog.
export default function PrintSheetPage({ session, onBack }) {
  const today = todayISO()
  const { tasks, loading: tasksLoading, error: tasksError } = useTasks(session)
  const { topThree, loading: topLoading, error: topError } = useTopThree(session)
  const { settings, loading: settingsLoading } = useSettings(session)

  const [usedCodes, setUsedCodes] = useState([])
  const [previewId] = useState(() => crypto.randomUUID())
  const [previewQr, setPreviewQr] = useState('')
  // The sheet that was last saved; the page keeps showing its code and QR
  // so what prints is exactly what was recorded.
  const [saved, setSaved] = useState(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState(null)

  const loadUsedCodes = useCallback(async () => {
    const { data, error } = await supabase
      .from('print_sheets')
      .select('sheet_code')
      .eq('sheet_date', today)
    if (error) return { error }
    const codes = (data ?? []).map((r) => r.sheet_code)
    setUsedCodes(codes)
    return { codes }
  }, [today])

  useEffect(() => {
    let cancelled = false
    supabase
      .from('print_sheets')
      .select('sheet_code')
      .eq('sheet_date', today)
      .then(({ data, error }) => {
        if (!cancelled && !error) setUsedCodes((data ?? []).map((r) => r.sheet_code))
      })
    return () => { cancelled = true }
  }, [today])

  useEffect(() => {
    let cancelled = false
    QRCode.toString(previewId, QR_OPTIONS).then((svg) => {
      if (!cancelled) setPreviewQr(svg)
    })
    return () => { cancelled = true }
  }, [previewId])

  const sheet = useMemo(
    () => buildSheet({ topThree, tasks, today }),
    [topThree, tasks, today]
  )
  const quote = quoteForDate(settings.quotes, today)

  const shown = saved ?? { id: previewId, code: nextSheetCode(today, usedCodes), svg: previewQr }

  const insertSheet = (id, code) =>
    supabase.from('print_sheets').insert({
      id,
      user_id: session.user.id,
      sheet_date: today,
      sheet_code: code,
      manifest: sheet.manifest,
    })

  const handlePrint = async () => {
    setSaving(true)
    setSaveError(null)

    // Every press records a new sheet: A first, then B for a reprint.
    const id = saved ? crypto.randomUUID() : previewId
    let code = nextSheetCode(today, usedCodes)
    let { error } = await insertSheet(id, code)

    // Someone (another tab) took this letter first — reload and try once more.
    if (error?.code === '23505') {
      const fresh = await loadUsedCodes()
      code = nextSheetCode(today, fresh.codes ?? usedCodes)
      ;({ error } = await insertSheet(id, code))
    }

    if (error) {
      setSaving(false)
      setSaveError(error.message)
      return
    }

    const svg = await QRCode.toString(id, QR_OPTIONS)
    setUsedCodes((current) => [...current, code])
    setSaving(false)
    flushSync(() => setSaved({ id, code, svg }))
    window.print()
  }

  const loading = tasksLoading || topLoading || settingsLoading
  const loadError = tasksError || topError

  return (
    <div className="print-route">
      <div className="print-toolbar">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onBack}>← Back to Today</button>
        <div className="print-toolbar-status">
          {saved && !saveError && <span>Saved as sheet {saved.code}. Printing again makes a new sheet.</span>}
          {saveError && (
            <span className="error-text">
              Couldn't save this sheet ({saveError}). It will print, but it can't be checked in by photo later.
            </span>
          )}
        </div>
        {saveError ? (
          <button type="button" className="btn btn-outline btn-sm" onClick={() => window.print()}>Print anyway</button>
        ) : null}
        <button type="button" className="btn btn-progress btn-sm" onClick={handlePrint} disabled={loading || saving}>
          {saving ? 'Saving…' : 'Print'}
        </button>
      </div>

      {loadError && <p className="error-text print-toolbar-status">{loadError}</p>}

      {loading ? (
        <p className="print-loading">Loading today's tasks...</p>
      ) : (
        <div className="print-stage">
          <DailySheet
            today={today}
            sheetCode={shown.code}
            qrSvg={shown.svg}
            quote={quote}
            topRows={sheet.topRows}
            todayRows={sheet.todayRows}
            overflowCount={sheet.overflowCount}
          />
        </div>
      )}
    </div>
  )
}
