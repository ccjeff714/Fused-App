import { useState } from 'react'

// Quote list for the printed daily sheet (DailySheet_Step1_Handoff_Spec.md
// §3). Stored in profiles.settings.quotes through useSettings, so no
// migration. One quote prints per day, rotating by date.
export default function DailySheetSettingsSection({ settings, updateSettings }) {
  const quotes = Array.isArray(settings.quotes) ? settings.quotes : []
  const [draft, setDraft] = useState('')

  const handleAdd = async (e) => {
    e.preventDefault()
    const text = draft.trim()
    if (!text) return
    const result = await updateSettings({ quotes: [...quotes, text] })
    if (!result?.error) setDraft('')
  }

  const handleRemove = (index) => {
    updateSettings({ quotes: quotes.filter((_, i) => i !== index) })
  }

  return (
    <>
      <h2 className="eyebrow settings-section-label spaced">Daily sheet</h2>
      <div className="settings-row">
        <span className="settings-row-label-group">
          <span className="settings-row-title">Quotes</span>
          <span className="settings-row-desc">One prints at the top of each day's sheet, a different one each day.</span>
        </span>
      </div>

      {quotes.length > 0 && (
        <ul className="quote-list">
          {quotes.map((q, i) => (
            <li key={`${i}-${q}`} className="quote-item">
              <span className="quote-text">{q}</span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => handleRemove(i)}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}

      <form className="quote-add" onSubmit={handleAdd}>
        <input
          type="text"
          className="select search-input"
          placeholder="Add a quote"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        <button type="submit" className="btn btn-outline btn-sm" disabled={!draft.trim()}>
          Add
        </button>
      </form>
    </>
  )
}
